FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY server.mjs ./
COPY public/ ./public/

USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>{if(!r.ok)process.exitCode=1}).catch(()=>{process.exitCode=1})"]
CMD ["node", "server.mjs"]
