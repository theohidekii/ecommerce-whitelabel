-- O gatilho de updated_at foi criado em laço na migration de regras: tabela nova precisa do seu.
CREATE TRIGGER login_attempts_set_updated_at BEFORE UPDATE ON login_attempts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
