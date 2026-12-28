// Necessary for jwt-decode to work with react-native
import "@react-native-anywhere/polyfill-base64";
import { jwtDecode } from "jwt-decode";

import { getData, StorageKeys } from "./storage";

/** `mustBeLive`: nobody, once the token's own expiry has passed. */
export const getLoggedUserID = async ({ mustBeLive = false } = {}) => {
  const token = await getData(StorageKeys.Token);

  if (!token) return;

  const payload = jwtDecode<{ exp?: number; id?: string; sub?: string }>(token);
  if (mustBeLive && (payload.exp ?? 0) * 1000 <= Date.now()) return;

  const userId = payload.sub ?? payload.id;
  if (!userId) return;

  return userId;
};
