FROM node:24-alpine AS base

WORKDIR /app
ENV PORT=8080
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>{if(!r.ok)process.exitCode=1}).catch(()=>{process.exitCode=1})"]

FROM base AS app
COPY server.mjs history.mjs ./
COPY public/ ./public/

FROM app AS test
COPY test/ ./test/
RUN ["node", "--test"]

FROM base AS demo
COPY demo/targets.mjs ./
CMD ["node", "targets.mjs"]

FROM app AS runtime
ENV NODE_ENV=production
USER root
RUN mkdir -p /data/history && chown node:node /data/history
USER node
CMD ["node", "server.mjs"]
