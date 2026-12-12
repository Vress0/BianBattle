import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  insertMatchMessage,
  isMessageId,
  isMissingReplyColumn,
  replySnippet,
  replyToIdOf,
} from "@/lib/message-replies";

const ID = "3f2b8c1e-7a4d-4e9b-9c1a-2b3c4d5e6f70";

/** Fake admin client whose insert() replies from a queue of results. */
function fakeAdmin(results: { error: { code?: string; message?: string } | null }[]) {
  const insert = vi.fn(async () => results.shift() ?? { error: null });
  const admin = { from: vi.fn(() => ({ insert })) } as unknown as SupabaseClient;
  return { admin, insert };
}

describe("message replies (回覆)", () => {
  it("accepts only uuid message ids", () => {
    expect(isMessageId(ID)).toBe(true);
    expect(isMessageId("1; drop table")).toBe(false);
    expect(isMessageId(42)).toBe(false);
    expect(replyToIdOf({ reply_to_id: ID })).toBe(ID);
    expect(replyToIdOf({})).toBeNull(); // column not migrated
  });

  it("quotes a short single-line snippet", () => {
    expect(replySnippet("  排隊\n是在練耐心  ")).toBe("排隊 是在練耐心");
    expect(replySnippet("一二三四五六", 4)).toBe("一二三四…");
  });

  it("recognises a missing reply_to_id column", () => {
    expect(isMissingReplyColumn({ code: "PGRST204", message: "Could not find the 'reply_to_id' column" })).toBe(true);
    expect(isMissingReplyColumn({ code: "42703" })).toBe(true);
    expect(isMissingReplyColumn({ code: "23505", message: "duplicate key" })).toBe(false);
    expect(isMissingReplyColumn(null)).toBe(false);
  });

  it("links the reply when the column exists", async () => {
    const { admin, insert } = fakeAdmin([{ error: null }]);
    expect(await insertMatchMessage(admin, { content: "x" }, ID)).toEqual({ error: null, replyLinked: true });
    expect(insert).toHaveBeenCalledWith({ content: "x", reply_to_id: ID });
  });

  it("still posts the message, unlinked, before the migration", async () => {
    const { admin, insert } = fakeAdmin([{ error: { code: "PGRST204" } }, { error: null }]);
    expect(await insertMatchMessage(admin, { content: "x" }, ID)).toEqual({ error: null, replyLinked: false });
    expect(insert).toHaveBeenLastCalledWith({ content: "x" });
  });

  it("does not hide other insert errors (e.g. duplicate AI line)", async () => {
    const { admin, insert } = fakeAdmin([{ error: { code: "23505", message: "duplicate key" } }]);
    expect((await insertMatchMessage(admin, { content: "x" }, ID)).error?.code).toBe("23505");
    expect(insert).toHaveBeenCalledTimes(1);
  });
});
