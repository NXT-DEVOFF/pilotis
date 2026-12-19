# Serveur de synchronisation Pilotis (fichier autonome, aucune dépendance npm).
# Placez une copie de dist-server/server.mjs (ou de resources/server/server.mjs
# de l’application installée) sous le nom « server.mjs » à côté de ce fichier.
FROM node:22-alpine

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    PILOTIS_SERVER_DATA=/data

WORKDIR /app
COPY server.mjs /app/server.mjs

RUN mkdir -p /data && chown -R node:node /data /app
USER node

VOLUME ["/data"]
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "const p=process.env.PORT||8787;fetch('http://127.0.0.1:'+p+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "/app/server.mjs"]
