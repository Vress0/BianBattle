export type RankTier =
  | "bronze"
  | "silver"
  | "gold"
  | "platinum"
  | "diamond"
  | "master"
  | "grandmaster";

export type MatchMode = "1v1" | "3v3" | "5v5";
export type RoomType = "debate" | "banter";
export type MatchStatus = "waiting" | "in_progress" | "finished";
export type TeamSide = "pro" | "con";
export type MatchResult = "win" | "loss";

export interface Player {
  id: string;
  name: string;
  debateRank: RankTier;
  banterRank: RankTier;
  debateMMR: number;
  banterMMR: number;
  wins: number;
  losses: number;
}

export interface RoomListItem {
  id: string;
  topic: string;
  mode: MatchMode;
  type: RoomType;
  currentPlayers: number;
  maxPlayers: number;
  status: MatchStatus;
  isRanked: boolean;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  side: TeamSide;
  content: string;
  timestamp: string;
  round: number;
}

export interface JudgeScore {
  logic: number;
  expression: number;
  counterArgument: number;
  total: number;
}

export interface TeamScore {
  pro: JudgeScore;
  con: JudgeScore;
}

export interface MatchData {
  id: string;
  topic: string;
  mode: MatchMode;
  type: RoomType;
  isRanked: boolean;
  currentRound: number;
  totalRounds: number;
  status: MatchStatus;
  proTeam: Player[];
  conTeam: Player[];
  messages: ChatMessage[];
  scores: TeamScore;
  aiJudgeComment: string;
}

export interface LeaderboardEntry {
  rank: number;
  player: Player;
  mmr: number;
  wins: number;
  losses: number;
  winRate: number;
  mode: RoomType;
}

export interface RecentMatch {
  id: string;
  topic: string;
  mode: MatchMode;
  type: RoomType;
  result: MatchResult;
  date: string;
  opponent: string;
}

// --- History / Bookmark / Note types ---

export type UserMatchResultKey = "win" | "loss" | "unrated" | "cancelled" | "active";

export interface HistoryMatchRow {
  id: string;
  title: string;
  mode: string;
  status: string;
  topic: string | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  ended_reason: string | null;
  winner_side: string | null;
  is_rated: boolean;
  userSide: string;
  opponentId: string | null;
  opponentName: string;
  opponentAvatarUrl: string | null;
  resultKey: UserMatchResultKey;
  isBookmarked: boolean;
  noteContent: string | null;
  /** Opponent is the AI practice seat. */
  opponentIsAi?: boolean;
  /** 天機判官 summary, when a verdict exists. */
  judgement?: {
    status: string;
    winner_side: string | null;
    pro_score: number | null;
    con_score: number | null;
    is_mock: boolean;
  } | null;
}

export interface DbMatchBookmark {
  id: string;
  match_id: string;
  user_id: string;
  created_at: string;
}

export interface DbMatchNote {
  id: string;
  match_id: string;
  user_id: string;
  note: string;
  created_at: string;
  updated_at: string;
}

// --- Supabase DB row types ---

export type MatchEndedReason =
  | "surrender"
  | "timeout"
  | "grace_surrender"
  | "grace_leave"
  | "cancelled"
  | string;

export interface DbMatch {
  id: string;
  title: string;
  mode: string;
  format: string;
  status: string;
  topic: string | null;
  pro_position: string | null;
  con_position: string | null;
  created_by: string | null;
  winner_side: string | null;
  started_at: string | null;
  ended_at: string | null;
  ended_reason: MatchEndedReason | null;
  surrendered_by: string | null;
  is_rated: boolean;
  current_phase: string | null;
  current_turn_side: string | null;
  phase_index: number;
  phase_started_at: string | null;
  phase_deadline_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbMatchPlayer {
  id: string;
  match_id: string;
  user_id: string;
  side: string;
  joined_at: string;
  nickname: string | null;
  last_seen_at: string | null;
  disconnected_at: string | null;
  forfeit_deadline_at: string | null;
  forfeited_at: string | null;
}

export interface DbMatchMessage {
  id: string;
  match_id: string;
  user_id: string;
  side: string;
  content: string;
  round: number;
  phase: string | null;
  message_type: string | null;
  created_at: string;
  nickname: string | null;
}

export interface DbMatchTypingStatus {
  match_id: string;
  user_id: string;
  side: string;
  is_typing: boolean;
  last_typed_at: string;
}
