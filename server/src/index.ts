import 'dotenv/config';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { createApp } from './app';

const httpServer = createServer(createApp());

// Temps réel : les salons de match (`match:{id}:club:{id}`) arrivent à l'étape 5.
const io = new Server(httpServer);
io.on('connection', (socket) => {
  console.log(`socket connecté ${socket.id}`);
});

const port = Number(process.env.PORT ?? 3001);
httpServer.listen(port, () => {
  console.log(`API FanTravel sur http://localhost:${port}`);
});
