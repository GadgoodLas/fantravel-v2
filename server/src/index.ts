import 'dotenv/config';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { createApp } from './app';
import { attachRealtime } from './realtime';
import { startMeetupReminders } from './services/matchNotifications';
import { startRetention } from './services/retention';
import { startLiveScores } from './services/liveScores';

const httpServer = createServer(createApp());

// Temps réel : salons de match (un par couple match × club), réservés aux membres.
attachRealtime(new Server(httpServer));

// Rappels « rendez-vous dans 1 h », vérifiés chaque minute.
startMeetupReminders();

// Effacement des données arrivées au bout de leur durée de conservation.
startRetention();

// Scores en direct des matchs suivis (quota Highlightly partagé avec l'import).
startLiveScores();

const port = Number(process.env.PORT ?? 3001);
httpServer.listen(port, () => {
  console.log(`API FanTravel sur http://localhost:${port}`);
});
