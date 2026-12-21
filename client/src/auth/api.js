import axios from "axios";

// Local development is isolated from production by default.
export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5050").replace(/\/$/, "");
export const publicApi = axios.create({ baseURL: API_URL, timeout: 25000 });
export const bearer = token => token ? { Authorization: "Bearer " + token } : {};
