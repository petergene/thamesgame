FROM node:24-alpine
RUN apk add --no-cache git
WORKDIR /app
COPY server.mjs live.js ./
USER node
ENV PORT=8080
CMD ["node","server.mjs"]
