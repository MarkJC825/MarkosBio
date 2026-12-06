alter table public.dose_response_curves
  add column if not exists is_provisional boolean not null default false;

comment on column public.dose_response_curves.is_provisional is
  'True when the 4PL optimiser did not meet its convergence criterion; estimates are retained for researcher review.';
