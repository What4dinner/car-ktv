# 自托管：只需要 Node.js，运行时没有第三方依赖
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY public ./public
COPY src ./src
COPY server ./server
ENV HOST=0.0.0.0 PORT=8787 NODE_ENV=production
EXPOSE 8787
USER node
CMD ["node", "server/node-server.js"]
