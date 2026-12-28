from src.llm.providers.ollama import OllamaProvider
from src.llm.providers.openai import OpenAIProvider
from src.llm.providers.anthropic import AnthropicProvider


def test_ollama_complete_uses_invoke():
    p = OllamaProvider(model="m", base_url="http://x")
    p._llm = type("L", (), {"invoke": staticmethod(lambda prompt: "respuesta ollama")})()
    assert p.complete("hola") == "respuesta ollama"


def test_openai_complete_extracts_content():
    p = OpenAIProvider(model="gpt", api_key="k")
    class _Resp:
        choices = [type("C", (), {"message": type("M", (), {"content": "respuesta openai"})()})()]
    p._client = type("Cli", (), {"chat": type("Ch", (), {"completions": type("Co", (), {
        "create": staticmethod(lambda **kw: _Resp())})()})()})()
    assert p.complete("hola") == "respuesta openai"


def test_anthropic_complete_joins_text_blocks():
    p = AnthropicProvider(model="claude", api_key="k")
    class _Block:
        type = "text"
        text = "respuesta anthropic"
    class _Resp:
        content = [_Block()]
    p._client = type("Cli", (), {"messages": type("M", (), {
        "create": staticmethod(lambda **kw: _Resp())})()})()
    assert p.complete("hola") == "respuesta anthropic"


def test_openai_complete_empty_choices_returns_empty():
    p = OpenAIProvider(model="gpt", api_key="k")
    class _Resp:
        choices = []
    p._client = type("Cli", (), {"chat": type("Ch", (), {"completions": type("Co", (), {
        "create": staticmethod(lambda **kw: _Resp())})()})()})()
    assert p.complete("hola") == ""


def test_anthropic_max_tokens_configurable():
    p = AnthropicProvider(model="claude", api_key="k", max_tokens=2048)
    captured = {}
    class _Block:
        type = "text"; text = "x"
    class _Resp:
        content = [_Block()]
    def _create(**kw):
        captured.update(kw)
        return _Resp()
    p._client = type("Cli", (), {"messages": type("M", (), {"create": staticmethod(_create)})()})()
    p.complete("hola")
    assert captured["max_tokens"] == 2048


def test_ollama_adapter_builds_real_client_without_contacting_server(monkeypatch):
    from langchain_ollama import OllamaLLM

    def invoke(client, prompt):
        assert client.model == "local-demo"
        assert client.base_url == "http://127.0.0.1:11434"
        return prompt.upper()

    monkeypatch.setattr(OllamaLLM, "invoke", invoke)
    provider = OllamaProvider("local-demo", "http://127.0.0.1:11434")
    assert provider.complete("hola") == "HOLA"
