-- CHỈ ĐỌC. Chạy ngay TRƯỚC và ngay SAU khi áp mig 170–171 (và sau khi gỡ). Một dòng kết quả.
SELECT
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'zz_bao_doi' AND tgenabled = 'O')                          AS trigger_bao_doi, -- 0 → 21
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'realtime' AND policyname = 'nghe_kenh_quan')          AS luat_nghe,       -- 0 → 1
  to_regprocedure('public.pos_changes_since(uuid,jsonb)') IS NOT NULL                                        AS co_hoi_bu,       -- f → t
  to_regprocedure('public.read_open_sessions(uuid,uuid[])') IS NOT NULL                                      AS co_doc_bill,     -- f → t
  position('read_open_sessions' in pg_get_functiondef('public.list_open_table_sessions(uuid)'::regprocedure)) > 0 AS ham_cu_la_vo, -- f → t
  position('order_item_void_requests' in pg_get_functiondef(COALESCE(to_regprocedure('public.read_open_sessions(uuid,uuid[])'),
    'public.list_open_table_sessions(uuid)'::regprocedure))) > 0                                              AS co_mig_166,      -- luôn t
  to_regclass('realtime.messages') IS NOT NULL                                                               AS co_kenh_rieng,   -- luôn t
  (SELECT count(*) FROM pg_stat_activity WHERE state <> 'idle' AND xact_start < now() - interval '5 seconds'
     AND backend_type = 'client backend')                                                                     AS giao_dich_treo,  -- phải 0
  (SELECT count(*) FROM pg_replication_slots) || '/' || current_setting('max_replication_slots')              AS khe_sao_chep,    -- phải còn trống ≥ 1
  (SELECT count(*) FROM public.table_sessions WHERE status = 'open')                                          AS ban_dang_mo;
