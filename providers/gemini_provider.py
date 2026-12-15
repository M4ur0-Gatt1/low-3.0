"""Google AI Studio (Gemini) — familia Gemini vía endpoint compatible OpenAI.

Al día (dic-2026, https://aistudio.google.com/docs/models):
  · Gemini 4: carbon (el más capaz), neon (casi carbon, ~3× más rápido, el
    recomendado para código), hydrogen (uso general, más barato).
  · Gemini 3.x: 3.8-flash, 3.6-flash y 3.5-flash-lite (volumen y bajo costo).
  · gemini-2.5-flash y -pro están deprecados (Google los desvía a 3.5-flash-lite
    y 3.8-flash); 2.0 y 1.5 ya no existen. config.py migra los guardados.

En Gemini 3 y 4 el razonamiento NO se apaga: el modelo puede pensar un rato
antes de escribir el primer carácter, y lo que piensa cuenta dentro de
max_tokens. Por eso este proveedor espera más que el resto y no deja que un
max_tokens chico se lo coma el razonamiento (la respuesta saldría vacía).
"""
import re

from providers.base import OpenAICompatProvider

# Lo que el endpoint /models lista y NO es un modelo de chat: voz, transcripción,
# imágenes, video, música, embeddings, robótica, investigación, mundos…
_NO_CHAT = re.compile(r"(live|tts|transcribe|translate|embedding|image|nano-banana|imagen|veo|lyria|genie|"
                      r"robotics|decision|omni|deep-research|antigravity|aqa|learnlm|gemma)", re.I)
# Los primeros del selector, en este orden; después, el resto que liste la API.
_RECOMENDADOS = ["gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen",
                 "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"]
_EFFORTS = ("minimal", "low", "medium", "high", "xhigh")


def piensa_siempre(model: str) -> bool:
    """¿Es un Gemini 3 o 4 (razonamiento que no se puede apagar)?"""
    return bool(re.match(r"(models/)?gemini-[34]", model or ""))


class GeminiProvider(OpenAICompatProvider):
    BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"
    MODELS = list(_RECOMENDADOS)
    MIN_TOKENS_RAZONANDO = 32768   # salida máxima de Gemini 4: 64K

    def __init__(self, api_key: str = None, **kwargs):
        effort = (kwargs.pop("reasoning_effort", "") or "").strip().lower()
        super().__init__(api_key=api_key, **kwargs)
        if piensa_siempre(self.model):
            # medido en la doc: con «high» (lo de fábrica en neon) puede pensar
            # más de un minuto en una tarea de código larga
            self.t.timeout = (10, 240)
            self.t.stream_timeout = (15, 240)
        # xhigh sólo existe en neon e hydrogen; minimal no existe en Gemini 4
        # (la API lo toma como low). Un valor raro no se manda.
        if effort in _EFFORTS and not (effort == "xhigh" and not re.search(r"gemini-4-(neon|hydrogen)", self.model)):
            self.t.extra_body = {"reasoning_effort": effort}

    @staticmethod
    def provider_name(): return "Google Gemini"
    @staticmethod
    def default_model(): return "gemini-4-neon"

    def _tokens(self, max_tokens):
        return max(max_tokens, self.MIN_TOKENS_RAZONANDO) if piensa_siempre(self.model) else max_tokens

    def chat(self, messages, system_prompt="", temperature=0.7, max_tokens=4096, tools=None):
        return super().chat(messages, system_prompt, temperature, self._tokens(max_tokens), tools)

    def chat_stream(self, messages, system_prompt="", temperature=0.7, max_tokens=4096, tools=None):
        yield from super().chat_stream(messages, system_prompt, temperature, self._tokens(max_tokens), tools)

    def list_models(self):
        """Los de chat, sin el prefijo «models/» que pone la API, con los
        recomendados primero."""
        vivos = [m.split("/", 1)[-1] for m in super().list_models()]
        vivos = [m for m in vivos if m.startswith("gemini") and not _NO_CHAT.search(m)]
        if not vivos:
            return list(self.MODELS)
        primero = [m for m in _RECOMENDADOS if m in vivos]
        return primero + sorted(m for m in vivos if m not in primero)
