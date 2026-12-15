FROM node:22-alpine AS development

WORKDIR /app

COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

ENV NODE_ENV=development
EXPOSE 3000

CMD ["npm", "run", "dev"]
