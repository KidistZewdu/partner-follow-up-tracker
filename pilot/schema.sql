CREATE TABLE IF NOT EXISTS staff (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text NOT NULL UNIQUE,
  display_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('editor', 'reviewer')),
  password_hash text NOT NULL
);

CREATE TABLE IF NOT EXISTS actions (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workstream text NOT NULL,
  partner text NOT NULL,
  action text NOT NULL,
  owner text NOT NULL,
  logged date NOT NULL CHECK (logged >= DATE '2000-01-01'),
  due date NOT NULL CHECK (due >= logged AND due <= DATE '2099-12-31'),
  status text NOT NULL CHECK (status IN ('Not started', 'In progress', 'Waiting on partner', 'Blocked', 'Complete', 'Cancelled')),
  completed date,
  note text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  create_key uuid UNIQUE,
  created_by integer REFERENCES staff(id),
  CHECK ((create_key IS NULL) = (created_by IS NULL)),
  CHECK ((status = 'Complete') = (completed IS NOT NULL)),
  CHECK (completed IS NULL OR completed BETWEEN logged AND DATE '2099-12-31'),
  CHECK (status <> 'Blocked' OR length(trim(note)) > 0)
);

CREATE TABLE IF NOT EXISTS action_history (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action_id integer NOT NULL REFERENCES actions(id),
  actor_id integer NOT NULL REFERENCES staff(id),
  version integer NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  before_record jsonb,
  after_record jsonb NOT NULL,
  UNIQUE (action_id, version)
);

CREATE TABLE IF NOT EXISTS initialization (
  id integer PRIMARY KEY CHECK (id = 1)
);
