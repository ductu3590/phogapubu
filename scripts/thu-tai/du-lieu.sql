-- Dữ liệu mẫu cỡ Yên Garden tối 28/12, số bàn đang ngồi GẤP ĐÔI: 24 bàn, mỗi bàn ~10 lượt gọi (tối đa 20). Tên người đều là giả.
BEGIN;
INSERT INTO stores(id,name,slug,payment_timing,payment_methods) VALUES
 ('10000000-0000-0000-0000-000000000001','Quán thử','quan-thu','postpay','{cash}'),
 ('10000000-0000-0000-0000-000000000002','Quán thử 2','quan-thu-2','postpay','{cash}');
INSERT INTO auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,
  confirmation_token,recovery_token,email_change,email_change_token_new)
SELECT '00000000-0000-0000-0000-000000000000',('20000000-0000-0000-0000-00000000000'||g)::uuid,'authenticated','authenticated','nguoi'||g||'@thu.test','x',now(),now(),now(),'{}','{}','','','','' FROM generate_series(1,8) g;
INSERT INTO mevo_operators(user_id,store_id,role,is_active,display_name)
SELECT ('20000000-0000-0000-0000-00000000000'||g)::uuid,'10000000-0000-0000-0000-000000000001',CASE g WHEN 1 THEN 'store_owner' WHEN 2 THEN 'store_cashier' ELSE 'store_staff' END,true,'Người '||g FROM generate_series(1,8) g;
INSERT INTO store_workflow_settings(store_id,kitchen_release_policy,staff_order_release_policy,reservations_enabled,reservation_preorder_enabled,table_session_idle_timeout_minutes)
VALUES ('10000000-0000-0000-0000-000000000001','pos_confirmation','pos_confirmation',true,true,360)
ON CONFLICT (store_id) DO UPDATE SET kitchen_release_policy='pos_confirmation',staff_order_release_policy='pos_confirmation',reservations_enabled=true,reservation_preorder_enabled=true,table_session_idle_timeout_minutes=360;
INSERT INTO table_areas(store_id,name) SELECT '10000000-0000-0000-0000-000000000001','Khu '||g FROM generate_series(1,3) g;
INSERT INTO tables(store_id,table_number,area_id) SELECT '10000000-0000-0000-0000-000000000001','B'||lpad(g::text,2,'0'),(SELECT id FROM table_areas WHERE store_id='10000000-0000-0000-0000-000000000001' ORDER BY id OFFSET g%3 LIMIT 1) FROM generate_series(1,72) g;
INSERT INTO menu_categories(store_id,name,sort_order) SELECT '10000000-0000-0000-0000-000000000001','Nhóm '||g,g FROM generate_series(1,14) g;
INSERT INTO menu_items(store_id,category_id,name,price,sort_order,description) SELECT '10000000-0000-0000-0000-000000000001',(SELECT id FROM menu_categories WHERE store_id='10000000-0000-0000-0000-000000000001' ORDER BY sort_order OFFSET g%14 LIMIT 1),'Món thử số '||g,(10+g)*1000,g,'Mô tả món' FROM generate_series(1,188) g;
-- 2.000 đơn cũ đã xong: DB cỡ như thật (cả hai quán).
WITH p AS (INSERT INTO table_sessions(store_id,table_id,status,opened_by,opened_at,last_activity_at,closed_at,close_reason)
  SELECT '10000000-0000-0000-0000-000000000001',(SELECT id FROM tables WHERE store_id='10000000-0000-0000-0000-000000000001' ORDER BY table_number OFFSET g%72 LIMIT 1),'closed','staff',now()-g*interval '3 hours',now()-g*interval '3 hours',now()-g*interval '3 hours'+interval '2 hours','paid' FROM generate_series(1,250) g RETURNING id,table_id,opened_at)
, o AS (INSERT INTO orders(store_id,table_id,session_id,status,total_amount,payment_method,order_source,created_at,payment_received_at)
  SELECT '10000000-0000-0000-0000-000000000001',p.table_id,p.id,'paid',50000,'cash','staff',p.opened_at+k*interval '10 minutes',p.opened_at+interval '2 hours' FROM p,generate_series(1,8) k RETURNING id)
INSERT INTO order_items(order_id,item_name,item_price,quantity) SELECT o.id,'Món cũ '||k,25000,1 FROM o,generate_series(1,2) k;
SET LOCAL session_replication_role = replica; -- nạp thẳng đặt bàn đã xác nhận, bỏ qua luật 'phải bắt đầu từ pending'
INSERT INTO reservations(store_id,status,customer_name,customer_phone,party_size,arrival_at,client_request_id,customer_token_hash,minimum_advance_minutes,booking_horizon_days,slot_interval_minutes,default_table_capacity,planning_hold_minutes,reservation_preorder_edit_cutoff_minutes)
SELECT '10000000-0000-0000-0000-000000000001',CASE WHEN g<=20 THEN 'confirmed' ELSE 'cancelled_by_store' END,'Khách '||g,'09000000'||lpad(g::text,2,'0'),4+g%8,date_trunc('hour',now())+(g+3)*interval '1 hour',gen_random_uuid(),repeat('0',64),30,7,30,6,180,30 FROM generate_series(1,96) g;
SET LOCAL session_replication_role = origin;
INSERT INTO print_agents(store_id,name,token_hash) SELECT ('10000000-0000-0000-0000-00000000000'||g)::uuid,'Máy '||g,encode(sha256(convert_to('may-in-'||g,'UTF8')),'hex') FROM generate_series(1,2) g;
COMMIT;
-- 24 bàn đang ngồi, gọi món qua đúng RPC mà nhân viên dùng.
DO $$ DECLARE b record; i int; r jsonb; BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated"}',true), set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
  FOR b IN SELECT id, row_number() OVER (ORDER BY table_number) n FROM tables WHERE store_id='10000000-0000-0000-0000-000000000001' ORDER BY table_number LIMIT 24 LOOP
    FOR i IN 1..(CASE WHEN b.n%6=0 THEN 20 ELSE 8 END) LOOP
      r := staff_create_order(b.id,(SELECT jsonb_agg(jsonb_build_object('menu_item_id',id,'quantity',1+i%3)) FROM (SELECT id FROM menu_items WHERE store_id='10000000-0000-0000-0000-000000000001' ORDER BY md5(id::text||i||b.n) LIMIT 1+i%2) m),'cash',gen_random_uuid());
      PERFORM pos_confirm_order((r->>'order_id')::uuid);
    END LOOP; END LOOP; END $$;
VACUUM ANALYZE;
-- Đơn mẫu không do ai gọi: màn nhân viên bắt đầu với các bàn Chưa ai phụ trách.
UPDATE orders SET created_by = NULL;
SELECT 'phiên mở', count(*) FROM table_sessions WHERE status='open' UNION ALL SELECT 'đơn', count(*) FROM orders UNION ALL SELECT 'dòng món', count(*) FROM order_items UNION ALL SELECT 'MB', pg_database_size('postgres')/1048576;
