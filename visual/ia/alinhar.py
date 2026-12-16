"""Alinha uma letra conhecida a um áudio com o stable-ts (Whisper), tudo local.

Entrada (JSON no stdin):
  { "audio": "caminho.f32",   # mono, 16 kHz, float32 sem cabeçalho
    "texto": "linha 1\\nlinha 2",
    "fonte": "mix" | "voz",   # música original ou stem só de voz
    "modelo": "small", "idioma": "pt" }

Saída (uma linha JSON por evento no stdout):
  {"etapa": "carregando"} · {"etapa": "alinhando", "progresso": 0.42}
  {"palavras": [[texto, inicio, fim, probabilidade], ...]}  ou  {"erro": "..."}
"""
import json
import os
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))


def diz(**dados):
    print(json.dumps(dados, ensure_ascii=False), flush=True)


def main():
    pedido = json.load(sys.stdin)
    diz(etapa="carregando")

    import numpy as np
    import stable_whisper
    import torch

    torch.set_num_threads(max(1, (os.cpu_count() or 2) - 1))
    audio = np.fromfile(pedido["audio"], dtype=np.float32)
    if audio.size < 16000:
        raise ValueError("Áudio curto demais.")

    modelo = stable_whisper.load_model(
        pedido.get("modelo") or "small",
        download_root=os.path.join(AQUI, "modelos"),
        device="cpu",
    )

    ultimo = [-1.0]

    def progresso(feito, total):
        if total:
            p = round(min(1.0, feito / total), 2)
            if p - ultimo[0] >= 0.02 or p >= 1.0:
                ultimo[0] = p
                diz(etapa="alinhando", progresso=p)

    diz(etapa="alinhando", progresso=0)
    mix = pedido.get("fonte") != "voz"
    resultado = modelo.align(
        audio,
        pedido["texto"],
        language=pedido.get("idioma") or "pt",
        verbose=None,
        progress_callback=progresso,
        # Canto segura nota bem mais que fala
        max_word_dur=8.0,
        # Na mix, olha só a faixa de frequência da voz
        only_voice_freq=mix,
        # Instrumental longo não vira palavra
        nonspeech_skip=4.0,
        regroup=False,
    )

    palavras = [
        [w.word, round(float(w.start), 3), round(float(w.end), 3), round(float(w.probability or 0), 3)]
        for w in resultado.all_words()
    ]
    diz(palavras=palavras)


if __name__ == "__main__":
    try:
        main()
    except Exception as erro:  # noqa: BLE001 - o app mostra a mensagem
        diz(erro=f"{type(erro).__name__}: {erro}")
        sys.exit(1)
