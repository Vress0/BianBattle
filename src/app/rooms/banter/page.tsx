import LobbyClient from "@/components/room/LobbyClient";
import { fetchLobbyData } from "@/lib/lobby-data";

export default async function BanterRoomPage() {
  const { userId, myMmr, rooms, hadError } = await fetchLobbyData("banter");

  return (
    <main className="ink-mist-bg min-h-screen bg-slate-950">
      <div className="relative mx-auto max-w-6xl px-4 py-10">
        <div className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-amber-300/90">
          修嘴場・BANTER LOBBY
        </div>
        <h1 className="serif-display text-3xl font-bold text-amber-50 md:text-4xl">嘴砲房</h1>
        <div className="gold-divider mt-3 w-24" />
        <p className="mt-3 text-slate-400">
          快速攻防、幽默反應、輕鬆開嘴，但別失去風度。
        </p>

        <div className="mt-4 rounded-2xl border border-amber-800/50 bg-amber-950/20 p-4">
          <p className="text-sm font-semibold text-amber-400">⚠️ 嘴砲安全規則</p>
          <p className="mt-1 text-sm text-slate-400">
            嘴砲可以幽默、可以犀利，但
            <span className="font-medium text-white">
              不能人身攻擊、歧視、霸凌或惡意羞辱
            </span>
            。違規者將被封禁。
          </p>
        </div>

        {hadError ? (
          <div className="mt-10 rounded-xl border border-red-900/50 bg-red-950/20 py-14 text-center">
            <p className="text-red-400">載入房間列表時發生錯誤，請稍後再試。</p>
          </div>
        ) : (
          <LobbyClient mode="banter" rooms={rooms} currentUserId={userId} myMmr={myMmr} />
        )}
      </div>
    </main>
  );
}
