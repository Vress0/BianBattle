import LobbyClient from "@/components/room/LobbyClient";
import { fetchLobbyData } from "@/lib/lobby-data";

export default async function DebateRoomPage() {
  const { userId, myMmr, rooms, hadError } = await fetchLobbyData("debate");

  return (
    <main className="ink-mist-bg min-h-screen bg-slate-950">
      <div className="relative mx-auto max-w-6xl px-4 py-10">
        <div className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-cyan-300/90">
          論道堂・DEBATE LOBBY
        </div>
        <h1 className="serif-display text-3xl font-bold text-amber-50 md:text-4xl">辯論房</h1>
        <div className="gold-divider mt-3 w-24" />
        <p className="mt-3 text-slate-400">
          正式回合制攻防，選擇立場，用邏輯與反駁打出勝負。
        </p>

        {hadError ? (
          <div className="mt-10 rounded-xl border border-red-900/50 bg-red-950/20 py-14 text-center">
            <p className="text-red-400">載入房間列表時發生錯誤，請稍後再試。</p>
          </div>
        ) : (
          <LobbyClient mode="debate" rooms={rooms} currentUserId={userId} myMmr={myMmr} />
        )}
      </div>
    </main>
  );
}
