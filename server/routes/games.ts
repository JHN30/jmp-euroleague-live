import { Router } from "express";
import type { GameListing } from "../../shared/model.ts";

export type FinishedGame = { listing: GameListing; body: Buffer; gzip: Buffer };

/** `/games` lists every game; `/games/:season/:game/timeline` serves a finished game's timeline, encoded once at startup. */
export function gamesRouter(listings: () => GameListing[], finished: Map<string, FinishedGame>) {
  const router = Router();
  router.get("/games", (_req, res) => {
    res.set("Cache-Control", "no-store").json(listings());
  });
  router.get("/games/:season/:game/timeline", (req, res) => {
    const { season, game } = req.params;
    if (!/^E\d{4}$/.test(season) || !/^\d{1,4}$/.test(game)) {
      res.status(400).json({ error: "Invalid game" });
      return;
    }
    const entry = finished.get(`${season}:${game}`);
    if (!entry) {
      res.status(404).json({ error: "No playback for this game" });
      return;
    }
    // The timeline never changes while the server runs: browsers keep it for an hour, then revalidate by ETag (304).
    const gzip = !!req.acceptsEncodings("gzip");
    res.set({ "Cache-Control": "public, max-age=3600", Vary: "Accept-Encoding" }).type("application/json");
    if (gzip) res.set("Content-Encoding", "gzip");
    res.send(gzip ? entry.gzip : entry.body);
  });
  return router;
}
