-- Zinny: data repairs that bring rows made by older code up to the current schema.
--
-- Applied after policies.sql by `npm run db:push`, `npm run db:migrate`, the deploy step and
-- the test setup. Every block is safe to run again: it only fills in what is missing.

-- Student records (v2 first release, step 1). Everyone who is a student, an alumnus or a
-- marketplace buyer of an institute gets that institute's record of them and a student ID,
-- in the order they joined. The year in the ID is the year they joined, in the institute's
-- time zone. The name and contact start as a copy of the person's login details.
do $$
declare
  r record;
  yy text;
  seq integer;
begin
  for r in
    select ra.university_id, ra.user_id,
           bool_or(ra.role = 'student') as is_student,
           bool_or(ra.role = 'alumni') as is_alumni,
           (select min(f.created_at) from role_assignments f
             where f.university_id = ra.university_id and f.user_id = ra.user_id
               and f.role in ('student', 'alumni', 'individual_learner')) as joined_at,
           u.timezone, coalesce(u.student_no_prefix, u.invoice_prefix) as prefix,
           p.name, p.email, p.phone,
           exists (select 1 from audit_log a
                    where a.university_id = ra.university_id
                      and ((a.action = 'user.join_code' and a.entity_id = ra.user_id::text)
                        or (a.action = 'user.join_request' and a.actor_user_id = ra.user_id))) as by_code
      from role_assignments ra
      join universities u on u.id = ra.university_id
      join users p on p.id = ra.user_id
     where ra.role in ('student', 'alumni', 'individual_learner') and ra.revoked_at is null
       and not exists (select 1 from students s where s.university_id = ra.university_id and s.user_id = ra.user_id)
     group by ra.university_id, ra.user_id, u.timezone, u.student_no_prefix, u.invoice_prefix, p.name, p.email, p.phone
     order by joined_at, ra.user_id
  loop
    yy := to_char(r.joined_at at time zone r.timezone, 'YY');
    insert into student_no_counters (university_id, year, last_seq) values (r.university_id, yy, 1)
      on conflict (university_id, year) do update set last_seq = student_no_counters.last_seq + 1
      returning last_seq into seq;
    insert into students (university_id, user_id, student_no, display_name, contact_email, contact_phone, source, status, created_at)
    values (
      r.university_id, r.user_id,
      r.prefix || '/' || yy || '/' || lpad(seq::text, 4, '0'),
      r.name, r.email, r.phone,
      (case when not r.is_student and not r.is_alumni then 'marketplace' when r.by_code then 'joining_code' else 'staff' end)::student_source,
      (case when r.is_alumni and not r.is_student then 'alumni' else 'active' end)::student_status,
      r.joined_at
    );
  end loop;
end $$;

-- Where each order came from (v2 first release, step 1). The column is new, so every order
-- made before it reads "portal". Marketplace purchases are told apart by what they bought
-- (a course's recordings, sold only there) or by the log entry their seat hold left.
update orders o
   set channel = 'marketplace'
 where o.channel = 'portal'
   and (exists (select 1 from batches b where b.id = o.batch_id and b.recorded)
     or exists (select 1 from audit_log a
                 where a.university_id = o.university_id and a.action = 'enrolment.hold'
                   and a.entity_id = o.enrolment_id::text and a.data->>'marketplace' = 'true'));

-- A student whose student role here was taken away has left (v2 first release, step 3). Before
-- "Mark as left" there was only "Remove role", which closed the portal to them and left their
-- record reading "active". A record is "left" when its person holds no student role at the
-- institute any more; nothing else about it changes, and "Bring back" reverses it.
update students s
   set status = 'left', updated_at = now()
 where s.status <> 'left'
   and exists (select 1 from role_assignments r
                where r.user_id = s.user_id and r.university_id = s.university_id
                  and r.role in ('student', 'alumni', 'individual_learner'))
   and not exists (select 1 from role_assignments r
                    where r.user_id = s.user_id and r.university_id = s.university_id
                      and r.role in ('student', 'alumni', 'individual_learner') and r.revoked_at is null);

-- The other way round: a record marked "left" whose person holds a student role again (they
-- were added again or accepted again before step 3 kept the two in step) is a student again.
-- A record erased at the person's own request stays as it is.
update students s
   set status = (case when exists (select 1 from role_assignments r
                                    where r.user_id = s.user_id and r.university_id = s.university_id
                                      and r.role in ('student', 'individual_learner') and r.revoked_at is null)
                      then 'active' else 'alumni' end)::student_status,
       updated_at = now()
 where s.status = 'left'
   and exists (select 1 from role_assignments r
                where r.user_id = s.user_id and r.university_id = s.university_id
                  and r.role in ('student', 'alumni', 'individual_learner') and r.revoked_at is null)
   and not exists (select 1 from audit_log a
                    where a.university_id = s.university_id and a.action = 'student.erase'
                      and a.entity = 'student' and a.entity_id = s.id::text);

-- Fee rules (v2 fees, part 1): the values Zinny starts with. The Super Admin changes them in
-- /platform/fees; these statements only fill in what is missing, so a change is never undone.
insert into fee_defaults (id, reminders, late_fees, limits, institutes_may)
values (
  'zinny',
  '{"on": true, "daysBefore": [3], "onDueDate": true, "everyDaysAfter": 7, "maxAfter": 3}',
  '{"on": false, "graceDays": 7, "kind": "flat", "flatPaise": 50000, "percentBp": 200, "repeatDays": 0, "capPaise": 200000}',
  '{"maxInstalments": 12, "minInstalmentPaise": 100000, "maxConcessionBp": 10000}',
  '{"reminders": true, "lateFees": true}'
)
on conflict do nothing;

insert into fee_templates (id, name, parts, position)
values
  ('6a0f5c1e-0000-4000-8000-000000000001', 'Pay in full', '[{"shareBp": 10000, "afterDays": 0}]', 1),
  ('6a0f5c1e-0000-4000-8000-000000000002', 'Two parts', '[{"shareBp": 5000, "afterDays": 0}, {"shareBp": 5000, "afterDays": 60}]', 2),
  ('6a0f5c1e-0000-4000-8000-000000000003', 'Three parts', '[{"shareBp": 4000, "afterDays": 0}, {"shareBp": 3000, "afterDays": 30}, {"shareBp": 3000, "afterDays": 60}]', 3)
on conflict do nothing;

insert into fee_concession_types (id, name, kind, default_value, max_value, position)
values
  ('6a0f5c1e-0000-4000-8000-000000000101', 'Sibling', 'percent', 1000, 2500, 1),
  ('6a0f5c1e-0000-4000-8000-000000000102', 'Merit scholarship', 'percent', 2500, 10000, 2),
  ('6a0f5c1e-0000-4000-8000-000000000103', 'Staff ward', 'percent', 5000, 10000, 3)
on conflict do nothing;

-- Who sells on the marketplace (admin redesign, part 1). An institute with anything on the
-- marketplace (a listing that isn't removed) keeps selling: it becomes "approved", with no
-- review of new listings and seats in live batches allowed, and its own log says so. An
-- institute that already has a row keeps it, so Zinny's later decisions are never undone.
-- It has sold since its first listing, so that is the row's date ("Selling since" on its
-- Seller status, "Since" on Zinny's Sellers page), not the day this ran. Rows an earlier run
-- dated with the day it ran, and that nobody has changed since (no person on them, the
-- backfill's own note), move back to the first listing too.
-- The listings are the marketplace module's table, read only where it exists.
do $$
begin
  if to_regclass('public.mkt_listings') is null then
    return;
  end if;
  with selling as (
    insert into seller_access (university_id, state, note, review, live_allowed, may_reapply, changed_at)
    select l.university_id, 'approved'::seller_state, 'Approved when approvals began', 'none', true, true, min(l.created_at)
      from mkt_listings l
     group by l.university_id
    having bool_or(l.status <> 'removed')
    on conflict (university_id) do nothing
    returning university_id
  )
  insert into audit_log (university_id, action, entity, entity_id, data)
  select s.university_id, 'marketplace.access', 'seller_access', s.university_id::text,
         jsonb_build_object('from', 'off', 'to', 'approved', 'action', 'backfill', 'note', 'Approved when approvals began', 'review', 'none', 'liveAllowed', true)
    from selling s;
  update seller_access a
     set changed_at = f.first_listed
    from (select university_id, min(created_at) as first_listed from mkt_listings group by university_id) f
   where f.university_id = a.university_id
     and a.state = 'approved'
     and a.changed_by is null
     and a.note = 'Approved when approvals began'
     and a.changed_at > f.first_listed;
end $$;

-- Saved roles that edit courses keep selling on the marketplace (admin redesign, part 1).
-- Listing came with "Create and edit courses"; now it is an ability of its own, and a saved
-- role grants only what it lists. So, once, every saved role (a custom role, or an institute's
-- or Zinny's change to a built-in role) that grants course.update also gets marketplace.view
-- and marketplace.manage, with an entry in its institute's log. Zinny's own log entry marks the
-- repair done: roles saved after it had the marketplace abilities on offer, and stay as saved.
do $$
begin
  if exists (select 1 from audit_log where university_id is null and action = 'backfill.marketplace_abilities') then
    return;
  end if;
  with given as (
    update custom_roles r
       set actions = r.actions || array(select a from unnest(array['marketplace.view', 'marketplace.manage']) a where not a = any(r.actions))
     where 'course.update' = any(r.actions)
       and not (r.actions @> array['marketplace.view', 'marketplace.manage'])
    returning r.id, r.university_id
  )
  insert into audit_log (university_id, action, entity, entity_id, data)
  select g.university_id, 'role.marketplace_abilities', 'custom_role', g.id::text, jsonb_build_object('added', array['marketplace.view', 'marketplace.manage'])
    from given g;
  insert into audit_log (university_id, action, entity, entity_id, data)
  values (null, 'backfill.marketplace_abilities', 'custom_roles', null, '{}'::jsonb);
end $$;

-- Marketplace refunds (admin redesign, part 7). The marketplace keeps one row per refunded
-- marketplace order: everything processed on it so far, and its part before GST (the amount
-- × the order's base ÷ its total, rounded down), so its net sales before GST are exact. New
-- refunds write it as they are processed (the payment.refunded handler); this fills in the
-- orders refunded before. An order that already has its row keeps it.
insert into mkt_refunds (university_id, listing_id, order_id, amount_paise, base_paise, refunded_at)
select o.university_id, l.listing_id, o.id, least(r.amount, o.total_paise),
       case when o.total_paise > 0 then floor(least(r.amount, o.total_paise)::numeric * o.base_paise / o.total_paise)::bigint else 0 end,
       coalesce(r.at, now())
  from orders o
  join (select order_id, sum(amount_paise)::bigint as amount, max(processed_at) as at
          from pay_refunds where status = 'processed' group by order_id) r on r.order_id = o.id
  join lateral (
    select coalesce(
      (select s.listing_id from mkt_seat_sales s where s.order_id = o.id),
      (select ml.id from mkt_listings ml where ml.batch_id = o.batch_id and ml.kind <> 'batch' order by ml.created_at desc limit 1)
    ) as listing_id
  ) l on l.listing_id is not null
 where o.channel = 'marketplace'
   and r.amount > 0
on conflict (order_id) do nothing;

-- Storefronts (admin redesign, part 7). An institute Zinny lets sell, or has paused, starts
-- with its storefront made from its latest application's name and about, as a new approval
-- makes it. One that already has a storefront keeps it.
insert into mkt_storefronts (university_id, name, about)
select distinct on (a.university_id) a.university_id, a.storefront_name, a.about
  from mkt_seller_applications a
  join seller_access sa on sa.university_id = a.university_id and sa.state in ('approved', 'paused')
 order by a.university_id, a.submitted_at desc
on conflict (university_id) do nothing;

-- A role's last day (fix A7). A role that ends was kept as the end of its last day in India
-- (23:59:59 +05:30) whatever the institute's time zone. It is now the end of that day where
-- the institute is, so access lasts through the whole day there and every screen reads the
-- same day back. This moves the ones kept the old way, for institutes outside India time, to
-- the end of the same day in their own time zone. A row already there is left alone.
update role_assignments ra
   set ends_at = ((ra.ends_at at time zone 'Asia/Kolkata')::date + time '23:59:59') at time zone u.timezone
  from universities u
 where u.id = ra.university_id
   and u.timezone <> 'Asia/Kolkata'
   and ra.ends_at is not null
   and (ra.ends_at at time zone 'Asia/Kolkata')::time = time '23:59:59'
   and ra.ends_at <> ((ra.ends_at at time zone 'Asia/Kolkata')::date + time '23:59:59') at time zone u.timezone;
