// Necessary for jwt-decode to work with react-native
import "@react-native-anywhere/polyfill-base64";
import { jwtDecode } from "jwt-decode";

import { getData, StorageKeys } from "./storage";

const readTokenPayload = async () => {
  const token = await getData(StorageKeys.Token);

  if (!token) return;

  return jwtDecode<{ exp?: number; id?: string; sub?: string }>(token);
};

export const getLoggedUserID = async () => {
  const payload = await readTokenPayload();

  const userId = payload?.sub ?? payload?.id;
  if (!userId) return;

  return userId;
};

/**
 * The same user, but only while the token's own expiry says the server can
 * still accept it. For decisions made before the server has been asked.
 */
export const getUserIDFromLiveToken = async () => {
  const payload = await readTokenPayload();

  if (!payload?.exp || payload.exp * 1000 <= Date.now()) return;

  return payload.sub ?? payload.id;
};
