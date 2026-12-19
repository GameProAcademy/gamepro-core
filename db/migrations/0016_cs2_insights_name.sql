-- Decisão do dono (19/12/2026): o nome oficial da plataforma passa a ser "CS2 INSIGHTS" (antes "CS2 PRO").
-- Só o nome exibido muda; a chave `cs2pro` (entitlements, clients, auditoria) continua a mesma.
update billing_applications set name = 'CS2 INSIGHTS', updated_at = now() where app_key = 'cs2pro';
update oauth_clients set name = 'CS2 INSIGHTS', updated_at = now() where client_id = 'cs2pro';
