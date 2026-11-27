-- Schema reconstructed from the SQL used in backend/. Safe to re-run.
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS question_sets (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS questions (
  id SERIAL PRIMARY KEY,
  question_set_id INT NOT NULL REFERENCES question_sets(id) ON DELETE CASCADE,
  content_text TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS answer_options (
  id SERIAL PRIMARY KEY,
  question_id INT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  option_text TEXT NOT NULL,
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS media_assets (
  id SERIAL PRIMARY KEY,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  media_type TEXT NOT NULL,
  file_size BIGINT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS question_media (
  id SERIAL PRIMARY KEY,
  question_id INT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  media_id INT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  display_order INT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS question_expected_media (
  id SERIAL PRIMARY KEY,
  question_id INT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  display_order INT NOT NULL DEFAULT 0,
  uploaded_media_id INT REFERENCES media_assets(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS game_sessions (
  id SERIAL PRIMARY KEY,
  host_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  room_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'waiting',
  game_mode TEXT NOT NULL DEFAULT 'classroom',
  player_selection_mode TEXT NOT NULL DEFAULT 'host',
  question_time_limit INT NOT NULL DEFAULT 30,
  enable_fifty_fifty BOOLEAN NOT NULL DEFAULT TRUE,
  enable_ask_audience BOOLEAN NOT NULL DEFAULT TRUE,
  enable_phone_a_friend BOOLEAN NOT NULL DEFAULT TRUE,
  enable_ask_host BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS session_players (
  id SERIAL PRIMARY KEY,
  session_id INT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  nickname TEXT NOT NULL,
  total_score INT NOT NULL DEFAULT 0,
  is_connected BOOLEAN NOT NULL DEFAULT FALSE,
  socket_id TEXT,
  joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS session_questions (
  id SERIAL PRIMARY KEY,
  session_id INT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  original_question_id INT REFERENCES questions(id) ON DELETE SET NULL,
  content_text TEXT NOT NULL,
  display_order INT NOT NULL,
  points INT NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS session_answer_options (
  id SERIAL PRIMARY KEY,
  session_question_id INT NOT NULL REFERENCES session_questions(id) ON DELETE CASCADE,
  option_text TEXT NOT NULL,
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS session_question_media (
  id SERIAL PRIMARY KEY,
  session_question_id INT NOT NULL REFERENCES session_questions(id) ON DELETE CASCADE,
  file_name TEXT, file_path TEXT, media_type TEXT,
  display_order INT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS player_attempts (
  id SERIAL PRIMARY KEY,
  session_id INT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  player_id INT NOT NULL REFERENCES session_players(id) ON DELETE CASCADE,
  attempt_number INT NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  end_reason TEXT,
  current_question_order INT NOT NULL DEFAULT 1,
  total_score INT NOT NULL DEFAULT 0,
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ended_at TIMESTAMP
);
CREATE TABLE IF NOT EXISTS answers (
  id SERIAL PRIMARY KEY,
  attempt_id INT NOT NULL REFERENCES player_attempts(id) ON DELETE CASCADE,
  session_question_id INT NOT NULL REFERENCES session_questions(id) ON DELETE CASCADE,
  selected_option_id INT REFERENCES session_answer_options(id) ON DELETE SET NULL,
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  points_earned INT NOT NULL DEFAULT 0,
  answered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS attempt_lifelines (
  id SERIAL PRIMARY KEY,
  attempt_id INT NOT NULL REFERENCES player_attempts(id) ON DELETE CASCADE,
  lifeline_type TEXT NOT NULL,
  used_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (attempt_id, lifeline_type)
);
