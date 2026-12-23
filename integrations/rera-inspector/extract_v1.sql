-- NaviSpaces extract, version 1. Views over RERA Inspector's Maharashtra tables, to be applied in `rerarating`.
-- The views are the boundary: NaviSpaces reads their exported rows and never RERA Inspector's tables.
-- Exposed: register facts and prices from registered agreements. Not exposed: health score, AI verdicts or text,
-- complaints, litigation, photos, Google Places fields, promoter PAN/GST/bank details, or any flat-level row.
-- A change to a column list needs a new version (_v2); `create or replace` cannot change columns anyway.

-- Which registrations are in Navi Mumbai and the Panvel/Uran side of Raigad.
-- `district` and `location` (the taluka) come from the MahaRERA search card; `locality` is the filed village.
-- Values checked against the database on 23 Dec 2026.
create or replace view navispaces_extract_v1_scope as
with p as (
  select project_id,
         upper(btrim(registration_no)) as registration_no,
         lower(btrim(coalesce(district, ''))) as district,
         lower(btrim(coalesce(location, ''))) as taluka,
         lower(btrim(coalesce(locality, ''))) as village,
         btrim(coalesce(pincode, '')) as pincode
    from projects
   where btrim(coalesce(registration_no, '')) <> ''
), r as (
  select project_id, registration_no,
         case
           -- Panvel and Uran filings made under Thane district with the village typed as "Navi Mumbai".
           when district = 'thane' and village = 'navi mumbai'
                and pincode in ('400702','400707','410206','410208','410209','410210','410218')
             then 'panvel-uran'
           -- The Thane taluka also holds Thane city and Mira-Bhayandar, so the taluka alone is not enough.
           when district = 'thane' and taluka in ('thane', 'ctso thane') and (
                  (pincode in ('400614','400701','400703','400705','400706','400708','400709','400710')
                   and village <> 'kalwa')
                  or village in ('airoli','ghansoli','koparkharane','kopar khairane','turbhe','vashi','sanpada',
                                 'juinagar','nerul','belapur','kukshet','pawne','pawane')
                  or (village = 'navi mumbai' and pincode not in ('400605','400615')))
             then 'navi-mumbai-thane'
           -- MahaRERA spells the district Raigarh.
           when district in ('raigad','raigarh') and taluka in ('panvel','uran')
             then 'panvel-uran'
         end as region
    from p
)
select distinct on (registration_no) project_id, registration_no, region
  from r
 where region is not null
 order by registration_no, project_id desc;

-- Every home or shop row the promoter filed, with the area converted to sq ft. Internal: not exported.
-- The carpet field is nominally m2 but many promoters type sq ft, so the unit is decided once per project from
-- the median residential value (< 200 means m2). Same rule as reraready/src/lib/projects.ts aggregateUnitConfigs.
create or replace view navispaces_extract_v1_unit_rows as
with u as (
  select s.project_id,
         coalesce(nullif(btrim(x->>'unitTypeName'), ''), nullif(btrim(x->>'unitTypeOthers'), ''), 'Other') as unit_type,
         lower(coalesce(x->>'isResidential', '')) like 'res%' as is_residential,
         lower(btrim(coalesce(x->>'unitSellStatusName', ''))) as sell_status,
         case when x->>'unitCarpetAreaSqmts' ~ '^\s*[0-9]+(\.[0-9]+)?\s*$'
              then nullif((x->>'unitCarpetAreaSqmts')::numeric, 0) end as carpet_raw
    from navispaces_extract_v1_scope s
    join project_details d on d.project_id = s.project_id
                          and d.ok and d.api_name = 'getProjectBuildingWingsFloorUnit'
   cross join lateral jsonb_array_elements(
           case jsonb_typeof(d.payload) when 'array' then d.payload when 'object' then jsonb_build_array(d.payload)
                else '[]'::jsonb end) x
   where jsonb_typeof(x) = 'object'
), m as (
  select project_id,
         coalesce(percentile_disc(0.5) within group (order by carpet_raw) filter (where is_residential),
                  percentile_disc(0.5) within group (order by carpet_raw)) as med
    from u group by project_id
), f as (
  select u.*, case when m.med < 200 then 10.7639 else 1 end as factor,
         m.med * case when m.med < 200 then 10.7639 else 1 end as anchor
    from u join m using (project_id)
)
select project_id, unit_type, is_residential, sell_status,
       round((case
          -- a single row typed in the other unit lands about 10x off the project's typical size
          when (carpet_raw * factor > anchor * 6 or carpet_raw * factor < anchor / 6)
           and (carpet_raw * case when factor = 1 then 10.7639 else 1 end) between anchor / 6 and anchor * 6
          then carpet_raw * case when factor = 1 then 10.7639 else 1 end
          else carpet_raw * factor
        end) / 5) * 5 as carpet_sqft
  from f;

-- One row per MahaRERA registration (a phase). NaviSpaces upserts on registration_no.
create or replace view navispaces_extract_v1_phases as
select
  s.registration_no,
  -- Phases of one real-world project share a project_key (RERA Inspector's grouping).
  coalesce(gm.group_slug, lower(s.registration_no)) as project_key,
  coalesce(gc.display_name, p.name) as project_name,
  s.project_id as rera_project_id,
  p.name as phase_name,
  p.promoter_name,
  bc.slug as brand_slug,
  bc.display_name as brand_name,
  coalesce(g.general->>'projectTypeName', gd.payload->>'projectTypeName') as project_type,
  coalesce(cs.payload->'coreStatus'->>'statusName', g.general->>'projectStatusName',
           g.general->>'projectCurrentStatus') as status,
  -- project_score can be newer than the filings, so a lapse in either counts.
  case when gd.payload is null then ps.is_lapsed
       else coalesce(gd.payload->>'isProjectLapsed', '') in ('1', 'true') or coalesce(ps.is_lapsed, false) end as is_lapsed,
  case when cs.payload is not null then
    coalesce(cs.payload->'coreStatus'->>'isDeregistered', '') in ('1', 'true')
    or coalesce(cs.payload->'coreStatus'->>'statusName', '') ~* 'de-?\s?registered' end as is_deregistered,
  case when cs.payload is not null then
    coalesce(cs.payload->'coreStatus'->>'isAbeyance', '') in ('1', 'true')
    or coalesce(cs.payload->'coreStatus'->>'statusName', '') ~* 'abeyance' end as is_in_abeyance,
  -- Finished, on the register's own evidence (order and wording follow src/delivery.ts).
  case
    when cs.payload->'coreStatus'->>'statusName' ~* '^\s*completed\s*$' then 'portal_status'
    when coalesce(g.general->>'projectCurrentStatus', g.general->>'projectStatusName') ~* 'complet|occupa'
      then 'status_text'
    when docs.evidence is not null then docs.evidence
    -- filings not held in this copy: the completion flag RERA Inspector had already worked out from them
    when g.general is null and ps.is_complete then 'materialized'
  end as completion_evidence,
  -- A date, as this view has always had: `create or replace` cannot change a column's type. The filing's text is
  -- cast only when it is a real day of the calendar, else it is null.
  coalesce(p.rera_registration_date,
           case when gd.payload->>'reraRegistrationDate' ~ '^[12][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' then
             case when substr(gd.payload->>'reraRegistrationDate', 9, 2)::int
                       <= extract(day from (left(gd.payload->>'reraRegistrationDate', 7) || '-01')::date + interval '1 month - 1 day')
                  then left(gd.payload->>'reraRegistrationDate', 10)::date end
           end) as registration_date,
  -- project_score also carries plain register facts; they stand in where the filings are not held.
  coalesce(poss.original_completion_date, ps.original_completion::text) as original_completion_date,
  coalesce(poss.current_completion_date, ps.possession_date::text) as current_completion_date,
  case when g.general is null then ps.revision_count else poss.revision_count end as revision_count,
  b.tower_count,
  b.max_floors_proposed,
  b.max_floors_sanctioned,
  coalesce(b.total_units, inv.unit_rows, nullif(sv.total_units, 0)) as total_units,
  b.residential_units,
  b.non_residential_units,
  coalesce(inv.sold_units, case when sv.total_units > 0 then sv.sold_units end) as sold_units,
  coalesce(inv.unsold_units, case when sv.total_units > 0 then sv.unsold_units end) as unsold_units,
  p.locality,
  p.location as taluka,
  p.district,
  p.pincode,
  s.region,
  -- A pincode-centre guess is never a pin, so its coordinates do not cross.
  case when pg.source <> 'pinloc-centroid' then pg.lat end as lat,
  case when pg.source <> 'pinloc-centroid' then pg.lng end as lng,
  pg.source as geo_source,
  pg.confidence as geo_confidence,
  pg.corroboration_m as geo_corroboration_m,
  pa.verdict as pin_audit_verdict,
  case when pa.verdict in ('exact', 'near', 'wrong') then pa.verified_lat end as verified_lat,
  case when pa.verdict in ('exact', 'near', 'wrong') then pa.verified_lng end as verified_lng,
  p.detail_url as maharera_url,
  'https://www.rerainspector.com/' || s.registration_no as rera_inspector_url,
  coalesce(e.enriched_at, pp.as_of) as read_at
from navispaces_extract_v1_scope s
join projects p on p.project_id = s.project_id
left join project_enrichment e on e.project_id = s.project_id
left join project_group_member gm on gm.project_id = s.project_id
left join project_group_catalog gc on gc.slug = gm.group_slug
left join project_brand prj on prj.project_id = s.project_id
left join promoter_brand pb on pb.user_profile_id = e.user_profile_id
left join promoter_brand_catalog bc on bc.slug = coalesce(prj.brand_slug, pb.brand_slug)
left join project_geo pg on pg.project_id = s.project_id
left join pin_audit pa on pa.project_id = s.project_id
left join project_score ps on ps.project_id = s.project_id
left join project_sales_velocity sv on sv.project_id = s.project_id
left join project_progress pp on pp.project_id = s.project_id
left join lateral (
  select payload->'projectDetails'->'projectGeneralDetails' as general from project_details
   where project_id = s.project_id and ok and api_name = 'getProjectAndAssociatedPromoterDetails'
   order by fetched_at desc limit 1) g on true
left join lateral (
  select payload from project_details
   where project_id = s.project_id and ok and api_name = 'getProjectGeneralDetailsByProjectId'
   order by fetched_at desc limit 1) gd on true
left join lateral (
  select payload from project_details
   where project_id = s.project_id and ok and api_name = 'getProjectCurrentStatus'
   order by fetched_at desc limit 1) cs on true
left join lateral (
  -- A full occupation or completion certificate, or the architect's Form 4. Part and plinth ones never count.
  select case when bool_or(kind = 'oc_document') then 'oc_document'
              when bool_or(kind = 'form4') then 'form4' end as evidence
    from (
      select case
               when t ~ 'plin(th|t)|\ypart(ial)?\y|percent(age)?[ _.-]*(of[ _.-]*)?complet' then null
               when t ~ '\ynot[ _.-]*(yet[ _.-]*)?(applicable|received|obtained|issued|available)\y|\yawaited\y|\yapplied[ _.-]*for\y|\yapplication[ _.-]*for\y' then null
               when t ~ 'occupa(tion|ncy)|\yoc\y|\ybcc\y|building[ _.-]*completion|completion[ _.-]*cert|certificate[ _.-]*of[ _.-]*completion' then 'oc_document'
               when t ~ '\yform[ _.-]*(no\.?[ _.-]*)?(4|iv)\y|completion[ _.-]*of[ _.-]*(the[ _.-]*)?project'
                    and t !~ '\yform[ _.-]*(no\.?[ _.-]*)?(1|2a?|3|5)\y' then 'form4'
             end as kind
        from (
          select lower(concat_ws(' ', x->>'documentName', x->>'documentFileName', x->>'documentDescription')) as t
            from project_details d
           cross join lateral jsonb_array_elements(
                   case jsonb_typeof(d.payload) when 'array' then d.payload else '[]'::jsonb end) x
           where d.project_id = s.project_id and d.ok
             and d.api_name in ('getUploadedDocuments', 'getMigratedDocuments')
        ) names
    ) kinds
) docs on true
left join lateral (
  -- The date in force is the latest deadline on the record; the original is the earliest ever promised.
  select min(original) as original_completion_date,
         greatest(max(revised), left(g.general->>'projectProposeComplitionDate', 10)) as current_completion_date,
         count(*) filter (where is_revision)::int as revision_count
    from (
      select nullif(left(x->>'originalProjectProposeCompletionDate', 10), '') as original,
             nullif(left(x->>'projectProposeRevisedCompletionDate', 10), '') as revised,
             true as is_revision
        from project_details d
       cross join lateral jsonb_array_elements(
               case jsonb_typeof(d.payload) when 'array' then d.payload when 'object' then jsonb_build_array(d.payload)
                    else '[]'::jsonb end) x
       where d.project_id = s.project_id and d.ok and d.api_name = 'getProjectPreviousExtensionDetails'
         and jsonb_typeof(x) = 'object'
    ) x
) poss on true
left join lateral (
  select count(*)::int as tower_count,
         max(case when x->>'noOfBuildingWingFloorProposed' ~ '^[0-9]{1,3}$'
                  then (x->>'noOfBuildingWingFloorProposed')::int end) as max_floors_proposed,
         max(case when x->>'noOfBuildingWingFloorSanctioned' ~ '^[0-9]{1,3}$'
                  then (x->>'noOfBuildingWingFloorSanctioned')::int end) as max_floors_sanctioned,
         -- Older filings carry no unit list and MahaRERA then sends 0 in all three counts. That is "not filed", so null.
         nullif(sum(u.total), 0)::int as total_units,
         case when sum(u.total) > 0 then sum(u.homes) end::int as residential_units,
         case when sum(u.total) > 0 then sum(u.others) end::int as non_residential_units
    from project_details d
   cross join lateral jsonb_array_elements(
           case jsonb_typeof(d.payload) when 'array' then d.payload when 'object' then jsonb_build_array(d.payload)
                else '[]'::jsonb end) x
   cross join lateral (
     select case when x->>'totalUnitCount' ~ '^[0-9]{1,6}$' then (x->>'totalUnitCount')::int end as total,
            case when x->>'residentialUnitCount' ~ '^[0-9]{1,6}$' then (x->>'residentialUnitCount')::int end as homes,
            case when x->>'nonResidentialUnitCount' ~ '^[0-9]{1,6}$' then (x->>'nonResidentialUnitCount')::int end as others) u
   where d.project_id = s.project_id and d.ok and d.api_name = 'getBuildingWingUnitSummary'
     and jsonb_typeof(x) = 'object'
  having count(*) > 0
) b on true
left join (
  select project_id,
         count(*)::int as unit_rows,
         count(*) filter (where sell_status in ('sold', 'booked'))::int as sold_units,
         count(*) filter (where sell_status = 'unsold')::int as unsold_units
    from navispaces_extract_v1_unit_rows
   group by project_id
) inv on inv.project_id = s.project_id;

create or replace view navispaces_extract_v1_buildings as
select s.registration_no,
       coalesce(x->>'advertisedBuildingNameNumber', x->>'buildingNameNumber', 'Building') as building_name,
       case when x->>'noOfBuildingWingFloorProposed' ~ '^[0-9]{1,3}$'
            then (x->>'noOfBuildingWingFloorProposed')::int end as floors_proposed,
       case when x->>'noOfBuildingWingFloorSanctioned' ~ '^[0-9]{1,3}$'
            then (x->>'noOfBuildingWingFloorSanctioned')::int end as floors_sanctioned,
       -- 0 units in a building means its unit list was not filed.
       case when x->>'totalUnitCount' ~ '^[1-9][0-9]{0,5}$' then (x->>'totalUnitCount')::int end as total_units,
       case when x->>'totalUnitCount' ~ '^[1-9][0-9]{0,5}$' and x->>'residentialUnitCount' ~ '^[0-9]{1,6}$'
            then (x->>'residentialUnitCount')::int end as residential_units
  from navispaces_extract_v1_scope s
  join project_details d on d.project_id = s.project_id and d.ok and d.api_name = 'getBuildingWingUnitSummary'
 cross join lateral jsonb_array_elements(
         case jsonb_typeof(d.payload) when 'array' then d.payload when 'object' then jsonb_build_array(d.payload)
              else '[]'::jsonb end) x
 where jsonb_typeof(x) = 'object';

create or replace view navispaces_extract_v1_unit_mix as
select s.registration_no,
       u.unit_type,
       u.is_residential, -- its own row: some filings call every home and every shop "Other",
       count(*)::int as total_units,
       count(*) filter (where u.sell_status in ('sold', 'booked'))::int as sold_units,
       count(*) filter (where u.sell_status = 'unsold')::int as unsold_units,
       min(u.carpet_sqft)::int as carpet_min_sqft,
       max(u.carpet_sqft)::int as carpet_max_sqft
  from navispaces_extract_v1_scope s
  join navispaces_extract_v1_unit_rows u on u.project_id = s.project_id
 group by s.registration_no, u.unit_type, u.is_residential;

-- One row per extension on the register. The builder's free-text delay reason does not cross.
create or replace view navispaces_extract_v1_possession_revisions as
select s.registration_no,
       row_number() over (partition by s.registration_no
                          order by case when x->>'projectExtensionId' ~ '^[0-9]+$'
                                        then (x->>'projectExtensionId')::bigint end,
                                   x->>'projectProposeRevisedCompletionDate')::int as seq,
       x->>'projectExtensionApplicationNo' as application_no,
       nullif(left(x->>'originalProjectProposeCompletionDate', 10), '') as original_date,
       nullif(left(x->>'projectProposeRevisedCompletionDate', 10), '') as revised_date
  from navispaces_extract_v1_scope s
  join project_details d on d.project_id = s.project_id
                        and d.ok and d.api_name = 'getProjectPreviousExtensionDetails'
 cross join lateral jsonb_array_elements(
         case jsonb_typeof(d.payload) when 'array' then d.payload when 'object' then jsonb_build_array(d.payload)
              else '[]'::jsonb end) x
 where jsonb_typeof(x) = 'object';

-- The builder's latest self-reported stage percentages. RERA Inspector keeps no Maharashtra quarterly history,
-- so this is one snapshot per registration; history builds up in NaviSpaces from one import to the next.
create or replace view navispaces_extract_v1_progress as
select s.registration_no, pp.as_of, pp.total_stages, pp.tracked_stages, pp.completed_stages, pp.avg_pct,
       pp.furthest_stage, pp.furthest_pct, pp.stages
  from navispaces_extract_v1_scope s
  join project_progress pp on pp.project_id = s.project_id;

-- Registered agreements, by quarter. Already limited upstream to quarters with 3 or more sales.
create or replace view navispaces_extract_v1_prices as
select s.registration_no, ps.quarter, ps.n as sales_count,
       ps.median_rate_psf, ps.p25_rate_psf, ps.p75_rate_psf, ps.median_consideration
  from navispaces_extract_v1_scope s
  join project_price_stats ps on ps.project_id = s.project_id;

-- Pincode and pincode+taluka benchmarks (3 or more projects per quarter). NaviSpaces node rates should be
-- worked out from prices + phase positions; these are here as a cross-check.
create or replace view navispaces_extract_v1_locality_prices as
with pins as (
  select distinct p.pincode from navispaces_extract_v1_scope s join projects p on p.project_id = s.project_id
   where p.pincode ~ '^[1-9][0-9]{5}$'
)
select l.scope_kind, l.scope_key, l.quarter, l.n_projects, l.n_sales, l.median_rate_psf
  from locality_price_index l
 where l.scope_kind in ('pincode', 'pinloc')
   and split_part(l.scope_key, '|', 1) in (select pincode from pins);
