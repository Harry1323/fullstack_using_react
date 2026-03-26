# --------------------------
# Stage 1 — Build the Vite app
# --------------------------
FROM node:22-alpine AS build

WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

# --------------------------
# Stage 2 — Serve using Nginx
# --------------------------
FROM nginx:1.25-alpine

# Copy build output
COPY --from=build /app/dist /usr/share/nginx/html

# Copy nginx.conf (this file MUST exist)
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]