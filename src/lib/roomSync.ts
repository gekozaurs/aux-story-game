/**
 * "Refetch this" messages between the players of a room.
 *
 * Supabase can't filter DELETE events by room, so instead of listening to every
 * delete in the database, whoever deletes a row tells the room which table to
 * reload. Changes to the room row itself (new round, new photo, play again)
 * already make everyone reload, so those don't need an announcement. A lost
 * message is repaired by the safety poll in useRoom.
 */
export const SYNC_KEYS = ["players", "subs", "boards"] as const;
export type SyncKey = (typeof SYNC_KEYS)[number];

interface RoomLink {
  /** Reload these tables in this browser */
  refetch: (keys: SyncKey[]) => void;
  /** Ask everyone else in the room to reload them */
  send: (keys: SyncKey[]) => void;
}

let link: RoomLink | null = null;

/** Called by useRoom while a room is open. Returns the cleanup. */
export function linkRoom(next: RoomLink) {
  link = next;
  return () => {
    if (link === next) link = null;
  };
}

/** Reload in this browser only (its copy turned out to be stale) */
export const refetch = (...keys: SyncKey[]) => link?.refetch(keys);

/** Rows were deleted: reload here and in every other player's browser */
export function announce(...keys: SyncKey[]) {
  link?.refetch(keys);
  link?.send(keys);
}
