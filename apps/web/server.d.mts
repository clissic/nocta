import type { Server } from "node:http";

export interface WebServerOptions {
  distDir?: string;
  limitPerMinute?: number;
}

export function createWebServer(options?: WebServerOptions): Server;
