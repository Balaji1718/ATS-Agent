
#!/usr/bin/env bash
set -euo pipefail

echo "==> 1. Setting up Python..."
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements.txt

echo "==> 2. Setting up TinyTeX..."

TEX_BIN="$HOME/.TinyTeX/bin/x86_64-linux"
TLMGR="$TEX_BIN/tlmgr"
PDFLATEX="$TEX_BIN/pdflatex"

if ! command -v pdflatex >/dev/null 2>&1 && [ ! -x "$PDFLATEX" ]; then
  echo "Installing TinyTeX..."
  curl -fsSL "https://yihui.org/tinytex/install-bin-unix.sh" | sh
fi

if [ -x "$PDFLATEX" ]; then
  export PATH="$TEX_BIN:$PATH"
fi

if ! command -v pdflatex >/dev/null 2>&1; then
  echo "ERROR: pdflatex was not found."
  exit 1
fi

if [ -x "$PDFLATEX" ]; then
  if [ ! -x "$TLMGR" ]; then
    echo "ERROR: tlmgr was not found at $TLMGR"
    exit 1
  fi

  echo "==> Installing LaTeX packages..."
  "$TLMGR" install titlesec enumitem setspace psnfss
fi

echo "==> Verifying LaTeX compiler..."
command -v pdflatex
pdflatex --version | head -n 2

echo "==> 3. Installing Node dependencies..."
npm run install:all

echo "==> 4. Building frontend and backend..."
npm run build

echo "==> 5. Creating runtime directories..."
mkdir -p output/web uploads

echo "==> Build complete!"
