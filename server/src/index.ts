import 'dotenv/config';
import { createServer } from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Server } from 'socket.io';
import { sql } from 'drizzle-orm';
import { db } from './db/client';
import { clubsRouter } from './routes/clubs';

const app = express();
app.use(express.json());

app.get('/api/health', async (_req, res) => {
  await db.execute(sql`select 1`);
  res.json({ ok: true });
});

app.use('/api/clubs', clubsRouter);

// Erreurs : un message lisible côté app, le détail dans la console serveur.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'Erreur serveur.' });
});

const httpServer = createServer(app);

// Temps réel : les salons de match (`match:{id}:club:{id}`) arrivent à l'étape 5.
const io = new Server(httpServer);
io.on('connection', (socket) => {
  console.log(`socket connecté ${socket.id}`);
});

const port = Number(process.env.PORT ?? 3001);
httpServer.listen(port, () => {
  console.log(`API FanTravel sur http://localhost:${port}`);
});
