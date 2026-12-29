-- Synthetic, idempotent staging data. No production dumps or personal data.
-- Applied with: pnpm staging:seed

INSERT INTO evacuation_centers (id, name, lng, lat, created_at, updated_at)
VALUES
	('seed-centro-evacuacion-1', 'Centro de Evacuación de Prueba 1 (seed)', -57.7185, -25.2848, '2026-12-01T12:00:00.000Z', '2026-12-01T12:00:00.000Z'),
	('seed-centro-evacuacion-2', 'Centro de Evacuación de Prueba 2 (seed)', -57.7042, -25.2761, '2026-12-01T12:00:00.000Z', '2026-12-01T12:00:00.000Z'),
	('seed-centro-evacuacion-3', 'Centro de Evacuación de Prueba 3 (seed)', -57.7311, -25.2934, '2026-12-01T12:00:00.000Z', '2026-12-01T12:00:00.000Z')
ON CONFLICT(id) DO UPDATE SET
	name = excluded.name,
	lng = excluded.lng,
	lat = excluded.lat,
	updated_at = excluded.updated_at;

INSERT INTO markers (
	id,
	type,
	status,
	moderation_status,
	moderated_at,
	description,
	contact_phone,
	donation_categories,
	lng,
	lat,
	created_at,
	updated_at,
	created_by_session_hash,
	deleted_at
)
VALUES
	(
		'11111111-1111-4111-8111-111111111111',
		'calle-inundada',
		'active',
		'approved',
		'2026-12-01T12:05:00.000Z',
		'Calle de prueba con agua (seed)',
		NULL,
		NULL,
		-57.7162,
		-25.2821,
		'2026-12-01T12:00:00.000Z',
		'2026-12-01T12:05:00.000Z',
		NULL,
		NULL
	),
	(
		'22222222-2222-4222-8222-222222222222',
		'arbol-caido',
		'active',
		'approved',
		'2026-12-01T12:10:00.000Z',
		'Árbol caído sobre la calle (seed)',
		NULL,
		NULL,
		-57.7219,
		-25.2876,
		'2026-12-01T12:06:00.000Z',
		'2026-12-01T12:10:00.000Z',
		NULL,
		NULL
	),
	(
		'33333333-3333-4333-8333-333333333333',
		'poste-caido',
		'resolved',
		'approved',
		'2026-12-01T12:15:00.000Z',
		'Poste caído ya resuelto (seed)',
		NULL,
		NULL,
		-57.7104,
		-25.2793,
		'2026-12-01T12:11:00.000Z',
		'2026-12-01T12:15:00.000Z',
		NULL,
		NULL
	),
	(
		'44444444-4444-4444-8444-444444444444',
		'punto-de-donaciones',
		'active',
		'approved',
		'2026-12-01T12:20:00.000Z',
		'Punto de donaciones de prueba (seed)',
		'+543718000000',
		'["alimentos","agua-potable","ropa-y-calzado"]',
		-57.7275,
		-25.2902,
		'2026-12-01T12:16:00.000Z',
		'2026-12-01T12:20:00.000Z',
		NULL,
		NULL
	),
	(
		'55555555-5555-4555-8555-555555555555',
		'sin-clasificar',
		'active',
		'approved',
		'2026-12-01T12:25:00.000Z',
		'Marcador legado de prueba (seed)',
		NULL,
		NULL,
		-57.7008,
		-25.2695,
		'2026-12-01T12:21:00.000Z',
		'2026-12-01T12:25:00.000Z',
		NULL,
		NULL
	)
ON CONFLICT(id) DO UPDATE SET
	type = excluded.type,
	status = excluded.status,
	moderation_status = excluded.moderation_status,
	moderated_at = excluded.moderated_at,
	description = excluded.description,
	contact_phone = excluded.contact_phone,
	donation_categories = excluded.donation_categories,
	lng = excluded.lng,
	lat = excluded.lat,
	created_at = excluded.created_at,
	updated_at = excluded.updated_at,
	created_by_session_hash = excluded.created_by_session_hash,
	deleted_at = excluded.deleted_at;

INSERT INTO pumping_stations (
	id,
	name,
	lng,
	lat,
	status,
	status_updated_at,
	created_at,
	updated_at
)
VALUES
	('zanjon-centrico', 'Estación de Bombeo - Zanjón Céntrico', -57.713882, -25.285045, 'running', '2026-12-01T12:30:00.000Z', '2026-12-15T22:58:44.000Z', '2026-12-01T12:30:00.000Z'),
	('los-andes-y-barrera', 'Estación de Bombeo Los Andes y Barrera', -57.719688, -25.277974, 'stopped', '2026-12-01T12:31:00.000Z', '2026-12-15T22:58:44.000Z', '2026-12-01T12:31:00.000Z'),
	('espana-y-barrera', 'Estación de Bombeo Ytororó', -57.70625, -25.295728, 'unknown', NULL, '2026-12-15T22:58:44.000Z', '2026-12-15T22:58:44.000Z'),
	('loyola', 'Estación de Bombeo Loyola', -57.725422, -25.263653, 'running', '2026-12-01T12:32:00.000Z', '2026-12-17T00:20:36.000Z', '2026-12-01T12:32:00.000Z'),
	('libertad', 'Estación de Bombeo Libertad', -57.712094, -25.278333, 'unknown', NULL, '2026-12-21T18:35:37.000Z', '2026-12-21T18:35:37.000Z'),
	('santiago-del-estero', 'Estación de Bombeo Santiago del Estero', -57.730496, -25.276768, 'unknown', NULL, '2026-12-29T02:28:26.000Z', '2026-12-29T02:28:26.000Z'),
	('sarmiento', 'Estación de Bombeo Sarmiento', -57.705558, -25.28895, 'unknown', NULL, '2026-12-29T21:32:57.000Z', '2026-12-29T21:32:57.000Z')
ON CONFLICT(id) DO UPDATE SET
	status = excluded.status,
	status_updated_at = excluded.status_updated_at,
	updated_at = excluded.updated_at;

INSERT INTO pumping_station_status_events (id, station_id, status, created_at)
VALUES
	('seed-station-event-1', 'zanjon-centrico', 'running', '2026-12-01T12:30:00.000Z'),
	('seed-station-event-2', 'los-andes-y-barrera', 'stopped', '2026-12-01T12:31:00.000Z'),
	('seed-station-event-3', 'loyola', 'running', '2026-12-01T12:32:00.000Z')
ON CONFLICT(id) DO UPDATE SET
	station_id = excluded.station_id,
	status = excluded.status,
	created_at = excluded.created_at;

INSERT INTO system_settings (key, value, updated_at)
VALUES
	('system.greeting', 'Entorno de staging (seed)', '2026-12-01T12:35:00.000Z')
ON CONFLICT(key) DO UPDATE SET
	value = excluded.value,
	updated_at = excluded.updated_at;

INSERT INTO road_closures (
	id,
	title,
	description,
	lng,
	lat,
	starts_at,
	ends_at,
	created_at,
	updated_at,
	deleted_at
)
VALUES
	(
		'seed-corte-activo',
		'Puente de Prueba Cortado (seed)',
		'Corte total por mantenimiento preventivo (seed).',
		-57.7172,
		-25.2804,
		'2026-12-01T12:00:00.000Z',
		NULL,
		'2026-12-01T12:00:00.000Z',
		'2026-12-01T12:00:00.000Z',
		NULL
	),
	(
		'seed-corte-programado',
		'Acceso de Prueba Programado (seed)',
		'Corte programado para pruebas de estado futuro (seed).',
		-57.7284,
		-25.2742,
		'2027-01-15T03:00:00.000Z',
		'2027-01-16T03:00:00.000Z',
		'2026-12-01T12:00:00.000Z',
		'2026-12-01T12:00:00.000Z',
		NULL
	)
ON CONFLICT(id) DO UPDATE SET
	title = excluded.title,
	description = excluded.description,
	lng = excluded.lng,
	lat = excluded.lat,
	starts_at = excluded.starts_at,
	ends_at = excluded.ends_at,
	updated_at = excluded.updated_at,
	deleted_at = excluded.deleted_at;
