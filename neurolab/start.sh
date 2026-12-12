#!/bin/bash
# NeuroLab starten: legt beim ersten Mal eine virtuelle Umgebung an und installiert PyTorch.
cd "$(dirname "$0")" || exit 1
PY=""
for c in python3.13 python3.12 python3.11 python3.10 python3; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)'; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  echo "Python 3.10 oder neuer wird benötigt. Installation z. B. mit:  brew install python@3.12"
  exit 1
fi
if [ ! -x .venv/bin/python ]; then
  echo "Erster Start: richte die Umgebung ein (PyTorch wird heruntergeladen, ca. 1–2 Minuten) …"
  "$PY" -m venv .venv && .venv/bin/pip install --upgrade pip && .venv/bin/pip install -r requirements.txt || exit 1
fi
exec .venv/bin/python server.py "$@"
