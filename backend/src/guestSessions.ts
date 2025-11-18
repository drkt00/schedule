import crypto from "crypto";

interface GuestAccount {
  id: number;
  username: string;
  groupId: string | null;
  fullName: string | null;
  sessionTokenHash: string;
  sessionExpiresAt: string;
  createdAt: string;
}

// These in-memory maps intentionally reset after server restarts to expire guest accounts.
const guestAccounts = new Map<number, GuestAccount>();
const guestSessionIndex = new Map<string, number>();
let guestIdCounter = 1;

const generateGuestUsername = () => {
  const suffix = crypto.randomBytes(3).toString("hex");
  return `guest-${suffix}`;
};

export const createGuestAccount = (
  sessionTokenHash: string,
  sessionExpiresAt: string,
  groupId: string | null
) => {
  const id = -guestIdCounter;
  guestIdCounter += 1;
  const account: GuestAccount = {
    id,
    username: generateGuestUsername(),
    groupId,
    fullName: null,
    sessionTokenHash,
    sessionExpiresAt,
    createdAt: new Date().toISOString()
  };
  guestAccounts.set(id, account);
  guestSessionIndex.set(sessionTokenHash, id);
  return account;
};

export const getGuestById = (id: number) => guestAccounts.get(id);

export const getGuestBySessionHash = (hash: string) => {
  const guestId = guestSessionIndex.get(hash);
  if (guestId === undefined) {
    return undefined;
  }
  const guest = guestAccounts.get(guestId);
  if (!guest) {
    guestSessionIndex.delete(hash);
    return undefined;
  }
  if (guest.sessionTokenHash !== hash) {
    return undefined;
  }
  return guest;
};

export const updateGuestSessionToken = (
  guestId: number,
  nextTokenHash: string,
  nextExpiresAt: string
) => {
  const guest = guestAccounts.get(guestId);
  if (!guest) {
    return undefined;
  }
  guestSessionIndex.delete(guest.sessionTokenHash);
  guest.sessionTokenHash = nextTokenHash;
  guest.sessionExpiresAt = nextExpiresAt;
  guestSessionIndex.set(nextTokenHash, guestId);
  return guest;
};

export const updateGuestProfile = (
  guestId: number,
  updates: { groupId?: string | null; fullName?: string | null }
) => {
  const guest = guestAccounts.get(guestId);
  if (!guest) {
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(updates, "groupId")) {
    guest.groupId = updates.groupId ?? null;
  }
  if (Object.prototype.hasOwnProperty.call(updates, "fullName")) {
    guest.fullName = updates.fullName ?? null;
  }
  return guest;
};

export const removeGuestSessionByHash = (hash: string) => {
  const guestId = guestSessionIndex.get(hash);
  if (guestId === undefined) {
    return false;
  }
  guestSessionIndex.delete(hash);
  guestAccounts.delete(guestId);
  return true;
};

export const removeGuestById = (guestId: number) => {
  const guest = guestAccounts.get(guestId);
  if (!guest) {
    return false;
  }
  guestSessionIndex.delete(guest.sessionTokenHash);
  guestAccounts.delete(guestId);
  return true;
};
