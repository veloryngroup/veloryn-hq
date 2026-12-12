-- Veloryn Group - MVP-2B.5: Mayurix Creative Direction, Character/World Bibles & Storyboard Engine
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS mayurix_story_bibles (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id = 'MAYURIX'),
  working_title TEXT NOT NULL,
  genre TEXT NOT NULL,
  subgenre TEXT,
  tone TEXT NOT NULL,
  storytelling_style TEXT NOT NULL,
  visual_style TEXT NOT NULL,
  series_universe_id TEXT,
  episode_number INTEGER,
  story_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'active', 'archived')),
  created_by_actor_id TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mayurix_character_bibles (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id = 'MAYURIX'),
  story_id TEXT REFERENCES mayurix_story_bibles(id),
  canonical_name TEXT NOT NULL,
  character_json TEXT NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0 CHECK(locked IN (0, 1)),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mayurix_world_bibles (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id = 'MAYURIX'),
  story_id TEXT REFERENCES mayurix_story_bibles(id),
  environment_name TEXT NOT NULL,
  world_json TEXT NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0 CHECK(locked IN (0, 1)),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mayurix_storyboards (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id = 'MAYURIX'),
  story_id TEXT NOT NULL REFERENCES mayurix_story_bibles(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'awaiting_founder_review', 'approved', 'rejected', 'revision_requested')),
  shots_json TEXT NOT NULL,
  creative_qa_json TEXT,
  approved_by_actor_id TEXT,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mayurix_storyboards_story ON mayurix_storyboards (story_id, status);
CREATE INDEX IF NOT EXISTS idx_mayurix_chars_story ON mayurix_character_bibles (story_id);
CREATE INDEX IF NOT EXISTS idx_mayurix_worlds_story ON mayurix_world_bibles (story_id);
