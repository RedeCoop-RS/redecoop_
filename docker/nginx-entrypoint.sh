#!/bin/sh
set -eu

mkdir -p /var/lib/nginx/tmp/client_body /var/lib/nginx/logs /tmp/client_body

FRONTEND="${1:?usage: nginx-entrypoint.sh <website|dashboard|app-motorista>}"
CONF="/etc/nginx/frontends/${FRONTEND}.conf"

if [ ! -f "$CONF" ]; then
  echo "nginx config not found: $CONF" >&2
  exit 1
fi

# Site: sobe o blog ao vivo (posts publicados depois do build) ao lado do nginx.
# Se cair, volta sozinho; enquanto isso o nginx serve os arquivos do build.
# BLOG_LIVE=0 desliga.
BLOG_LIVE_SCRIPT=/app/website-live/blog-live.mjs
if [ "$FRONTEND" = "website" ] && [ "${BLOG_LIVE:-1}" != "0" ] && [ -f "$BLOG_LIVE_SCRIPT" ]; then
  (
    while true; do
      node "$BLOG_LIVE_SCRIPT" || echo "[blog-live] saiu com erro; reiniciando em 2s" >&2
      sleep 2
    done
  ) &
fi

exec nginx -g 'daemon off;' -c "$CONF"
