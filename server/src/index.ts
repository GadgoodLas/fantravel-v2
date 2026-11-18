import 'dotenv/config';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { createApp } from './app';
import { attachRealtime } from './realtime';

const httpServer = createServer(createApp());

// Temps réel : salons de match (un par couple match × club), réservés aux membres.
attachRealtime(new Server(httpServer));

const port = Number(process.env.PORT ?? 3001);
httpServer.listen(port, () => {
  console.log(`API FanTravel sur http://localhost:${port}`);
});
