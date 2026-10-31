# ── 1. Build the website ──────────────────────────────────
FROM node:20-bookworm-slim AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
COPY shared/ /app/shared/
RUN npm run build

# ── 2. Server with LaTeX for the IEEE PDF button ─────────
FROM node:20-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      texlive-latex-base texlive-latex-recommended texlive-latex-extra \
      texlive-science texlive-xetex texlive-fonts-recommended fonts-texgyre lmodern fontconfig \
 && rm -rf /var/lib/apt/lists/* \
 && fc-cache -f

WORKDIR /app
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev --no-audit --no-fund
COPY server/ server/
COPY shared/ shared/
COPY --from=client /app/client/dist client/dist

ENV NODE_ENV=production
ENV PORT=10000
EXPOSE 10000
CMD ["node", "server/src/index.js"]
