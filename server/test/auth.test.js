const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const path = require("node:path");
const { io } = require("../../client/node_modules/socket.io-client");
const { hashPassword, verifyPassword, validPassword } = require("../utils/password");
const { emergencyInput } = require("../utils/emergencyInput");
const User = require("../models/User");
const Session = require("../models/Session");
const RateBucket = require("../models/RateBucket");
const Emergency = require("../models/EmergencyRequest");
const { createApp } = require("../server");

const uri = process.env.TEST_MONGO_URI;
let server, base, responder, citizen, second, socket;
const sockets = [];
const password = "a long test passphrase!";
const input = { location: { latitude: 17.97, longitude: 79.59 }, peopleCount: 2,
  children: 1, elderly: 0, injured: 0, waterLevel: 1, emergencyType: "stranded", description: "TEST ONLY" };
const dbName = "floodlink_auth_test_" + randomBytes(8).toString("hex");

async function request(path, { method = "GET", token, body, headers = {} } = {}) {
  const res = await fetch(base + path, { method, headers: {
    ...headers, ...(token ? { Authorization: "Bearer " + token } : {}),
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, headers: res.headers, data: res.status === 204 ? null : await res.json() };
}
async function login(email, role) {
  const result = await request("/api/auth/" + role + "/login", { method: "POST", body: { email, password } });
  assert.equal(result.status, 200);
  return result.data.token;
}
function connect(token) {
  const client = io(base, { auth: { token }, forceNew: true, reconnection: false, timeout: 3000, transports: ["websocket"] });
  sockets.push(client);
  return client;
}
function once(client, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for " + event)), 5000);
    client.once(event, (...args) => { clearTimeout(timer); resolve(args[0]); });
  });
}

test("password and emergency validation", async () => {
  assert.equal(validPassword("short"), false);
  const first = await hashPassword(password);
  const secondHash = await hashPassword(password);
  assert.notEqual(first, secondHash);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword("wrong", first), false);
  assert.equal(emergencyInput({ ...input, status: "resolved" }).status, undefined);
  assert.equal(emergencyInput({ ...input, children: 3 }), null);
  assert.equal(emergencyInput({ ...input, location: { latitude: 100, longitude: 0 } }), null);
});

before(async () => {
  if (!uri) return;
  // Explicit, disposable database name. Never read MONGO_URI or drop the user's real database.
  process.env.RATE_LIMIT_SECRET = randomBytes(32).toString("hex");
  process.env.TRUST_PROXY_HOPS = "0";
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
  await Promise.all([User.init(), Session.init(), RateBucket.init(), Emergency.init()]);
  ({ server } = createApp());
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  sockets.forEach(client => client.disconnect());
  if (server) await new Promise(resolve => server.close(resolve));
  if (mongoose.connection.readyState === 1) {
    assert.equal(mongoose.connection.name, dbName);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("REST and Socket.IO authorization, registration, ownership, revocation and abuse controls", { skip: !uri, timeout: 90000 }, async () => {
  const reg = body => request("/api/auth/citizen/register", { method: "POST", body: { phone: "9876543210", confirmPassword: password, ...body } });
  assert.equal((await reg({ name: "Malicious", email: "bad@example.test", password, role: "responder" })).status, 403);
  const registered = await reg({ name: "Citizen one", email: "Citizen@Example.test", password });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.user.role, "citizen");
  citizen = registered.data.token;
  assert.equal((await reg({ name: "Duplicate", email: "citizen@example.test", password })).status, 409);
  const next = await reg({ name: "Citizen two", email: "second@example.test", password });
  second = next.data.token;
  assert.equal(next.status, 201);
  // Self-registration never creates a privileged session, even with forged fields.
  const apply = { name: "Test applicant", email: "applicant@example.test", phone: "9876543210", password, confirmPassword: password, organization: "Demo agency", responderId: "TEST-123", designation: "Volunteer", active: true, approvalStatus: "approved" };
  const application = await request("/api/auth/responder/register", { method: "POST", body: apply });
  assert.equal(application.status, 201);
  assert.equal(application.data.status, "pending");
  assert.equal(application.data.token, undefined);
  const applicant = await User.findOne({ email: apply.email });
  assert.equal(applicant.active, false);
  assert.equal(applicant.approvalStatus, "pending");
  assert.equal(await Session.countDocuments({ userId: applicant._id }), 0);
  assert.equal((await request("/api/auth/responder/login", { method: "POST", body: { email: apply.email, password } })).status, 403);
  assert.equal((await request("/api/auth/citizen/login", { method: "POST", body: { email: apply.email, password } })).status, 401);
  // Exercise the real operator CLI using the isolated test database.
  const cliUri = new URL(uri);
  cliUri.pathname = "/" + dbName;
  const cli = (...args) => run(process.execPath, [path.resolve(__dirname, "../scripts/responder.js"), ...args],
      { env: { ...process.env, MONGO_URI: cliUri.toString() }, timeout: 15000 });
  assert.match((await cli("pending")).stdout, /applicant@example.test/);
  assert.match((await cli("approve", apply.email)).stdout, /approved/);
  const approved = await login(apply.email, "responder");
  assert.equal((await request("/api/emergencies", { token: approved })).status, 200);
  assert.match((await cli("disable", apply.email)).stdout, /disabled/);
  assert.equal((await request("/api/emergencies", { token: approved })).status, 401);
  await assert.rejects(cli("approve", apply.email), /No pending responder/);
  const account = await User.create({ name: "Authorized operator", email: "operator@example.test", passwordHash: await hashPassword(password), role: "responder" });
  responder = await login(account.email, "responder");
  // Administrator signup is forbidden; a trusted operator creates the account.
  assert.equal((await request("/api/auth/admin/register", { method: "POST", body: apply })).status, 404);
  const adminEmail = "admin@example.test";
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.resolve(__dirname, "../scripts/admin.js"), "create", adminEmail, "Test Admin"],
      { env: { ...process.env, MONGO_URI: cliUri.toString() }, stdio: ["pipe", "pipe", "pipe"] });
    let error = "";
    child.stderr.on("data", chunk => { error += chunk; });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(error)));
    child.stdin.end(password);
  });
  const admin = await login(adminEmail, "admin");
  assert.equal((await request("/api/auth/admin/login", { method: "POST", body: { email: account.email, password } })).status, 401);
  assert.equal((await request("/api/admin/responders")).status, 401);
  for (const token of [citizen, responder]) {
    assert.equal((await request("/api/admin/responders", { token })).status, 403);
    assert.equal((await request("/api/admin/responders/" + applicant._id + "/approve", { token, method: "PATCH", body: {} })).status, 403);
  }
  assert.equal((await request("/api/emergencies", { token: admin })).status, 403);
  assert.match((await once(connect(admin), "connect_error")).message, /Unauthorized/);
  const adminApprove = { ...apply, email: "web-approve@example.test" };
  const adminReject = { ...apply, email: "web-reject@example.test" };
  for (const body of [adminApprove, adminReject]) {
    assert.equal((await request("/api/auth/responder/register", { method: "POST", body })).status, 201);
  }
  const pending = await request("/api/admin/responders?status=pending", { token: admin });
  assert.equal(pending.status, 200);
  assert.equal(pending.data.counts.pending, 2);
  assert.ok(pending.data.responders.every(r => !("passwordHash" in r) && r.approvalStatus === "pending"));
  const approveId = pending.data.responders.find(r => r.email === adminApprove.email)._id;
  const rejectId = pending.data.responders.find(r => r.email === adminReject.email)._id;
  const patch = (id, action, body = {}) => request("/api/admin/responders/" + id + "/" + action, { method: "PATCH", token: admin, body });
  assert.equal((await patch(rejectId, "reject")).status, 400);
  assert.equal((await patch(rejectId, "reject", { reason: "Test verification failed" })).status, 200);
  assert.equal((await patch(rejectId, "approve")).status, 409);
  assert.equal((await request("/api/auth/responder/login", { method: "POST", body: { email: adminReject.email, password } })).status, 401);
  assert.equal((await patch(approveId, "approve")).status, 200);
  assert.equal((await patch(approveId, "approve")).status, 409);
  const newlyApproved = await login(adminApprove.email, "responder");
  const newlyApprovedSocket = connect(newlyApproved);
  await once(newlyApprovedSocket, "connect");
  const disconnected = once(newlyApprovedSocket, "disconnect");
  assert.equal((await patch(approveId, "disable", { reason: "Test revocation" })).status, 200);
  await disconnected;
  assert.equal((await request("/api/emergencies", { token: newlyApproved })).status, 401);
  assert.equal((await request("/api/admin/responders?status=inactive", { token: admin })).data.counts.inactive, 3);
  const adminAccount = await User.findOne({ email: adminEmail });
  assert.equal(String((await User.findById(approveId)).approvedBy), String(adminAccount._id));
  assert.equal((await patch(adminAccount._id, "disable", { reason: "No" })).status, 409);
  assert.equal((await request("/api/auth/logout", { method: "POST", token: admin })).status, 204);
  assert.equal((await request("/api/admin/responders", { token: admin })).status, 401);

  assert.equal((await request("/api/auth/responder/login", { method: "POST", body: { email: "citizen@example.test", password } })).status, 401);
  assert.equal((await request("/api/auth/me", { token: citizen })).data.user.role, "citizen");
  assert.equal((await request("/api/auth/me", { token: "not-a-token" })).status, 401);
  for (const path of ["/api/emergencies", "/api/shelters", "/api/hazards", "/api/evacuation"]) {
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(path, { token: citizen })).status, 403);
  }
  for (const [path, method] of [["/api/emergencies/000000000000000000000001/status", "PATCH"], ["/api/shelters", "POST"], ["/api/hazards", "POST"], ["/api/shelters/000000000000000000000001", "PATCH"], ["/api/hazards/000000000000000000000001", "PATCH"]]) {
    assert.equal((await request(path, { method, body: {} })).status, 401);
    assert.equal((await request(path, { method, token: citizen, body: {} })).status, 403);
  }
  for (const token of [undefined, citizen, "forged"]) {
    assert.match((await once(connect(token), "connect_error")).message, /Unauthorized/);
  }
  socket = connect(responder);
  await once(socket, "connect");
  const incoming = once(socket, "newEmergency");
  const submissionId = randomUUID();
  const guest = await request("/api/emergencies", { method: "POST", body: { ...input, submissionId, status: "resolved", priority: "low", citizenId: account._id, assignedResponder: "Fake" } });
  assert.equal(guest.status, 201);
  assert.equal(guest.data.emergency.status, "new");
  const received = await incoming;
  assert.equal(received._id, guest.data.emergency._id);
  assert.equal(received.assignedResponder, null);
  assert.equal(received.submissionKey, undefined);
  const retry = await request("/api/emergencies", { method: "POST", body: { ...input, submissionId } });
  assert.equal(retry.status, 200);
  assert.equal(retry.data.emergency._id, received._id);
  assert.equal((await request("/api/emergencies", { method: "POST", body: { ...input, submissionId, peopleCount: 3 } })).status, 409);
  const stored = await Emergency.findById(received._id);
  assert.equal(stored.citizenId, null);
  const own = await request("/api/emergencies", { method: "POST", token: citizen, body: input });
  assert.equal(own.status, 201);
  const mine = await request("/api/emergencies/mine", { token: citizen });
  assert.deepEqual(mine.data.emergencies.map(e => e._id), [own.data.emergency._id]);
  assert.equal((await request("/api/emergencies/mine", { token: second })).data.emergencies.length, 0);
  assert.equal((await request("/api/emergencies/mine")).status, 401);
  assert.equal((await request("/api/emergencies", { method: "POST", body: { ...input, injured: -1 } })).status, 400);
  assert.equal((await request("/api/emergencies", { method: "POST", body: { ...input, description: "x".repeat(20000) } })).status, 413);
  const statusEvent = once(socket, "emergencyStatusUpdated");
  const status = await request("/api/emergencies/" + received._id + "/status", { method: "PATCH", token: responder, body: { status: "assigned", responderName: "Spoof" } });
  assert.equal(status.status, 200);
  assert.equal(status.data.emergency.assignedResponder, account.name);
  assert.equal((await statusEvent).assignedResponder, account.name);
  assert.equal((await request("/api/emergencies", { token: responder })).data.count, 2);
  const hazard = await request("/api/hazards", { method: "POST", token: responder, body: { location: input.location, hazardType: "flooded_road", reportedBy: "Spoof" } });
  assert.equal(hazard.status, 201);
  assert.equal(hazard.data.hazard.reportedBy, account.name);
  const shelter = await request("/api/shelters", { method: "POST", token: responder, body: { name: "Test shelter", location: input.location, capacity: 20 } });
  assert.equal(shelter.status, 201);
  assert.equal((await request("/api/shelters", { token: responder })).data.count, 1);
  assert.equal((await request("/api/hazards", { token: responder })).data.count, 1);
  assert.equal((await request("/api/evacuation?startLat=999&startLng=79&endLat=17&endLng=79", { token: responder })).status, 400);
  const revoked = once(socket, "disconnect");
  assert.equal((await request("/api/auth/logout", { method: "POST", token: responder })).status, 204);
  await revoked;
  assert.equal((await request("/api/emergencies", { token: responder })).status, 401);
  assert.match((await once(connect(responder), "connect_error")).message, /Unauthorized/);
  const fresh = await login(account.email, "responder");
  await User.updateOne({ _id: account._id }, { active: false });
  assert.equal((await request("/api/emergencies", { token: fresh })).status, 401);
  assert.match((await once(connect(fresh), "connect_error")).message, /Unauthorized/);
  assert.equal((await request("/api/auth/logout", { method: "POST", token: citizen })).status, 204);
  assert.equal((await request("/api/emergencies/mine", { token: citizen })).status, 401);
  await Session.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
  assert.equal((await request("/api/auth/me", { token: second })).status, 401);
  let limited;
  for (let i = 0; i < 25; i++) {
    limited = await request("/api/emergencies", { method: "POST", body: { ...input, peopleCount: 0 }, headers: { "X-Forwarded-For": "203.0.113." + (i+1) } });
  }
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
});
