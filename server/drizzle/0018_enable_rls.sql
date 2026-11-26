-- Supabase expose le schéma public par son API (PostgREST) : sans RLS, n'importe qui ayant l'URL du projet
-- pourrait lire ou modifier les tables. L'app passe uniquement par le serveur, connecté avec le compte
-- propriétaire des tables, que la RLS ne restreint pas. Aucune politique : l'API publique ne voit plus rien.
ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "api_usage" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "attendance" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "club" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "club_member" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "competition" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "feedback" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "match" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "match_alert" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "meetup" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "meetup_vote" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "message" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "moderation_log" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "moderator_flag" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "post" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "post_comment" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "post_reaction" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "push_subscription" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "report" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "stadium" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "verification_request" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "verification_vote" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "visit_daily" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "visit_salt" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "visit_source" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "visit_unique" ENABLE ROW LEVEL SECURITY;
