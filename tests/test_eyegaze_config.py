import eyegaze_config as ec


def test_parse_dotenv_basic(tmp_path):
    env = tmp_path / ".env"
    env.write_text(
        "# comment\n"
        "OPENROUTER_API_KEY=abc\n"
        'OPENAI_MODEL="gpt-x"\n'
        "\n"
        "BAD LINE WITHOUT EQUALS\n"
        "EMPTY=\n",
        encoding="utf-8",
    )
    values = ec.parse_dotenv(env)
    assert values["OPENROUTER_API_KEY"] == "abc"
    assert values["OPENAI_MODEL"] == "gpt-x"
    assert values["EMPTY"] == ""
    assert len(values) == 3


def test_parse_dotenv_missing_file(tmp_path):
    assert ec.parse_dotenv(tmp_path / "nope.env") == {}


def test_load_dotenv_first_match_wins(tmp_path):
    (tmp_path / "a.env").write_text("KEY=from_a\n", encoding="utf-8")
    (tmp_path / "b.env").write_text("KEY=from_b\n", encoding="utf-8")
    loaded = ec.load_dotenv([tmp_path / "a.env", tmp_path / "b.env"])
    assert loaded["KEY"] == "from_a"
    assert ec.load_dotenv([tmp_path / "missing.env", tmp_path / "b.env"])["KEY"] == "from_b"


def test_cfg_env_overrides_dotenv(tmp_path, monkeypatch):
    dotenv = {"KEY": "from_env_file"}
    monkeypatch.delenv("KEY", raising=False)
    assert ec.cfg("KEY", "default", dotenv=dotenv) == "from_env_file"
    monkeypatch.setenv("KEY", "from_environment")
    assert ec.cfg("KEY", "default", dotenv=dotenv) == "from_environment"


def test_cfg_defaults_and_casts(monkeypatch):
    monkeypatch.delenv("NOPE_123", raising=False)
    assert ec.cfg("NOPE_123", 42, int, {}) == 42
    monkeypatch.setenv("NOPE_123", "7")
    assert ec.cfg("NOPE_123", 42, int, {}) == 7
    assert ec.cfg("NOPE_123", 42, float, {}) == 7.0


def test_cfg_bad_cast_exits(monkeypatch):
    monkeypatch.setenv("NOPE_123", "not-a-number")
    try:
        ec.cfg("NOPE_123", 0, int, {})
    except SystemExit as exc:
        assert "not-a-number" in str(exc)
    else:
        raise AssertionError("expected SystemExit")


def test_has_cfg(monkeypatch):
    monkeypatch.delenv("FLAG_X", raising=False)
    assert ec.has_cfg("FLAG_X", {}) is False
    assert ec.has_cfg("FLAG_X", {"FLAG_X": "1"}) is True
    monkeypatch.setenv("FLAG_X", "")
    assert ec.has_cfg("FLAG_X", {}) is False
    monkeypatch.setenv("FLAG_X", "0")
    assert ec.has_cfg("FLAG_X", {}) is True


def test_generator_candidates_order(tmp_path):
    a, b = ec.generator_dotenv_candidates(tmp_path)
    assert a == tmp_path / ".env"
    assert b == tmp_path.parent / ".env"


def test_app_prefixes_cover_providers():
    for prefix in ("OPENROUTER_", "OPENAI_", "ANTHROPIC_", "GEMINI_", "OLLAMA_"):
        assert prefix in ec.APP_ENV_PREFIXES
