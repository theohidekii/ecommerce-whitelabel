-- Busca tolerante a erro de digitação.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE TRIGGER stock_alerts_set_updated_at BEFORE UPDATE ON stock_alerts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
