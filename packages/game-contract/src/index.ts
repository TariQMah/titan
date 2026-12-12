// @hype/game-contract — single source of truth of the game API v1
// (ARCHITECTURE.md §11.2). Pre-wired barrel: the foundation and every domain
// contract are imported here so their declarations are registered in
// `catalogue` as soon as the package is imported. Do not reorder.

export * from "./catalog";
export * from "./common";
export * from "./domains/casino";
export * from "./domains/casino-arcade";
export * from "./domains/challenges-contracts";
export * from "./domains/economy";
export * from "./domains/farm";
export * from "./domains/items";
export * from "./domains/items-found";

// Domain contracts (each domain edits only its own file).
export * from "./domains/maps";
export * from "./domains/players-chat";
export * from "./domains/presentation-gamemodes";
export * from "./domains/quests-law";
export * from "./domains/server-admin";
export * from "./domains/server-hop";
export * from "./domains/server-status";
export * from "./domains/store";
export * from "./envelope";
export * from "./foundation";
export * from "./law";
export * from "./long-poll";
export * from "./registry";
export * from "./season";
