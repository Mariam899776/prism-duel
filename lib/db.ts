import { MongoClient, Db, Collection, ObjectId } from 'mongodb';

const URI = process.env.MONGODB_URI || process.env.MONGODB_URL || '';
const DB_NAME = process.env.MONGODB_DB || 'prism_duel';

export type RoomStatus = 'waiting' | 'playing' | 'finished';

export interface Room {
  _id: string;
  seed: number;
  status: RoomStatus;
  capacity: number;
  round: number;
  createdAt: Date;
  startedAt: Date | null;
  endsAt: Date | null;
}

export interface Player {
  _id: string;
  room: string;
  name: string;
  tokenHash: string;
  score: number;
  finished: boolean;
  rematch: boolean;
  joinedAt: Date;
  lastSeen: Date;
  lastScoreAt: Date | null;
}

export interface RoundRec {
  _id?: ObjectId;
  room: string;
  round: number;
  results: { name: string; score: number }[];
  winner: string | null;
  endedAt: Date;
}

export interface AuditRec {
  _id?: ObjectId;
  at: Date;
  actor: string;
  action: string;
  detail: Record<string, unknown>;
}

interface Store {
  client: MongoClient;
  db: Db;
  rooms: Collection<Room>;
  players: Collection<Player>;
  rounds: Collection<RoundRec>;
  audit: Collection<AuditRec>;
  indexes: Promise<void> | null;
}

const globalForDb = globalThis as unknown as { __prismDuel?: Store };

export function hasDatabase(): boolean {
  return URI.length > 0;
}

export async function store(): Promise<Store> {
  if (!URI) throw new Error('MONGODB_URI is not configured');
  if (!globalForDb.__prismDuel) {
    const client = new MongoClient(URI, {
      maxPoolSize: 8,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 8000,
      retryWrites: true
    });
    const db = client.db(DB_NAME);
    globalForDb.__prismDuel = {
      client,
      db,
      rooms: db.collection<Room>('rooms'),
      players: db.collection<Player>('players'),
      rounds: db.collection<RoundRec>('rounds'),
      audit: db.collection<AuditRec>('audit'),
      indexes: null
    };
  }
  const s = globalForDb.__prismDuel;
  if (!s.indexes) {
    s.indexes = (async () => {
      await Promise.all([
        s.rooms.createIndex({ status: 1 }),
        s.rooms.createIndex({ createdAt: -1 }),
        s.players.createIndex({ room: 1 }),
        s.players.createIndex({ lastSeen: -1 }),
        s.rounds.createIndex({ room: 1, round: -1 }),
        s.rounds.createIndex({ endedAt: -1 }),
        s.audit.createIndex({ at: -1 })
      ]);
    })().catch((err) => {
      s.indexes = null;
      throw err;
    });
  }
  await s.indexes;
  return s;
}

export async function audit(actor: string, action: string, detail: Record<string, unknown> = {}): Promise<void> {
  try {
    const s = await store();
    await s.audit.insertOne({ at: new Date(), actor, action, detail });
  } catch {
    /* auditing must never break a request */
  }
}

/** Rooms are disposable: drop anything older than 24h so the free tier stays small. */
export async function cleanupOldRooms(): Promise<void> {
  try {
    const s = await store();
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const stale = await s.rooms.find({ createdAt: { $lt: cutoff } }).project({ _id: 1 }).limit(50).toArray();
    if (!stale.length) return;
    const codes = stale.map((r) => r._id);
    await s.players.deleteMany({ room: { $in: codes } });
    await s.rooms.deleteMany({ _id: { $in: codes } });
  } catch {
    /* best effort */
  }
}
