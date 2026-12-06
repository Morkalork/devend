/**
 * Map 6, "Load Test": MEET the bomb. Three clusters of nine bricks, the middle
 * brick of each a bomb, the roll off for the rest, and the clusters far enough
 * apart that one blast never reaches the next (map.yml notes).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import yaml from "js-yaml";
import { LADDER, byLevel } from "./fixtures/maps";

type Ent = { id: string; x: number; y: number; width: number; height: number; brittle?: boolean; bomb?: boolean };

const map = byLevel(LADDER, 6)!;
const bricks = (map.entities ?? []) as unknown as Ent[];
const config = yaml.load(readFileSync(resolve(__dirname, "../../public/game-config.yml"), "utf8")) as { shard_bombs: { blast_radius: number; start_level: number } };

describe("Load Test", () => {
  it("is three clusters of nine one-touch bricks, a bomb at the heart of each, and no others", () => {
    expect(map.name).toBe("Load Test");
    expect(bricks).toHaveLength(27);
    expect(bricks.every(b => b.brittle === true)).toBe(true);
    expect(bricks.filter(b => b.bomb).map(b => b.id).sort()).toEqual(["a-22", "b-22", "c-22"]);
    expect(map.shardBombChance).toBe(0);
    expect(config.shard_bombs.start_level).toBeLessThanOrEqual(6);
  });

  it("puts every brick of a cluster in its bomb's reach, and no brick of another", () => {
    const reach = config.shard_bombs.blast_radius;
    const distance = (b: Ent, p: { x: number; y: number }) => {
      const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.width));
      const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.height));
      return Math.hypot(dx, dy);
    };
    for (const bomb of bricks.filter(b => b.bomb)) {
      const centre = { x: bomb.x + bomb.width / 2, y: bomb.y + bomb.height / 2 };
      const cluster = bomb.id[0];
      for (const b of bricks.filter(x => x !== bomb)) {
        if (b.id[0] === cluster) {
          expect(distance(b, centre), `${b.id} out of ${bomb.id}'s reach`).toBeLessThanOrEqual(reach);
        } else {
          expect(distance(b, centre), `${b.id} in ${bomb.id}'s reach`).toBeGreaterThan(reach);
        }
      }
    }
  });

  it("asks for one cluster and most of a second, leaving spare", () => {
    expect(map.win?.require).toEqual([{ kind: "smashed", count: 15, of: "shards" }]);
  });
});
