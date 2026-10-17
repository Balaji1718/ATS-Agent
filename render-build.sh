#!/usr/bin/env bash
# Native build script for Render Native Web Service / Linux native hosts (No Docker)
set -euo pipefail

echo "==> 1. Setting up Python virtual environment..."
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt

echo "==> 2. Setting up user-space LaTeX (TinyTeX) if pdflatex not found..."
if ! command -v pdflatex &> /dev/null; then
  if [ ! -f "$HOME/.TinyTeX/bin/x86_64-linux/pdflatex" ]; then
    echo "Installing TinyTeX to user directory..."
    curl -sL "https://yihui.org/tinytex/install-bin-unix.sh" | sh
  fi
  if [ -d "$HOME/.TinyTeX/bin/x86_64-linux" ]; then
    export PATH="$HOME/.TinyTeX/bin/x86_64-linux:$PATH"
    echo "Installing required LaTeX packages (titlesec, enumitem, setspace, psnfss)..."
    "$HOME/.TinyTeX/bin/x86_64-linux/tlmgr" install titlesec enumitem setspace psnfss collection-basic
  fi
fi

echo "==> 3. Installing Node.js dependencies for frontend & backend..."
npm run install:all

echo "==> 4. Building frontend and backend..."
npm run build

echo "==> 5. Ensuring runtime directories exist..."
mkdir -p output/web uploads

echo "==> Build complete!"
