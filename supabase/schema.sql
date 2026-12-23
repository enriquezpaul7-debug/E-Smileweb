-- E-Smile: esquema inicial para clínica compartida en Supabase
-- Ejecuta este archivo una sola vez en: Supabase → SQL Editor → New query → Run

-- 1. Estado compartido de la clínica (pacientes, odontogramas, formulario 033, agenda, finanzas)
create table if not exists public.esmile_estado (
  id integer primary key check (id = 1),
  version integer not null default 0,
  datos jsonb not null default '{"P":[],"MV":[],"TR":[],"CT":[],"ES":[]}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into public.esmile_estado (id, version, datos)
values (1, 0, '{"P":[],"MV":[],"TR":[],"CT":[],"ES":[]}'::jsonb)
on conflict (id) do nothing;

-- 2. Usuarios asignados de la clínica (autenticación y permisos)
create table if not exists public.esmile_usuarios (
  id uuid primary key default gen_random_uuid(),
  usuario text not null unique,
  sal text not null,
  hash text not null,
  es_admin boolean not null default false,
  activo boolean not null default true,
  token_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Seguridad: activar RLS sin políticas públicas.
-- Solo el servidor (/api/* en Vercel con SUPABASE_SERVICE_ROLE_KEY) puede acceder.
alter table public.esmile_estado enable row level security;
alter table public.esmile_usuarios enable row level security;

revoke all on table public.esmile_estado from anon, authenticated;
revoke all on table public.esmile_usuarios from anon, authenticated;

-- 4. Bucket privado para radiografías, fotos, PDF, DICOM y adjuntos
insert into storage.buckets (id, name, public)
values ('esmile-adjuntos', 'esmile-adjuntos', false)
on conflict (id) do update set public = false;
