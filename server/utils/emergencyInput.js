const types = ["stranded", "injury", "medical", "trapped", "evacuation", "other"];

function emergencyInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { location, peopleCount, emergencyType } = body;
  const { latitude, longitude } = location || {};
  const { children = 0, elderly = 0, injured = 0, waterLevel = 0, description = "" } = body;
  const numberIn = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
  if (!numberIn(latitude, -90, 90) || !numberIn(longitude, -180, 180) ||
      !Number.isSafeInteger(peopleCount) || peopleCount < 1 || peopleCount > 100000 ||
      ![children, elderly, injured].every(n => Number.isSafeInteger(n) && n >= 0 && n <= peopleCount) ||
      !numberIn(waterLevel, 0, 100) || !types.includes(emergencyType) ||
      typeof description !== "string" || description.length > 2000) return null;
  return { location: { latitude, longitude }, peopleCount, children, elderly, injured,
    waterLevel, emergencyType, description: description.trim() };
}
module.exports = { emergencyInput };
