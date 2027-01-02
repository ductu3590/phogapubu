-- Quán mẫu có sơ đồ xếp theo CỘT như Yên Garden (V / N / S / T), để thử chuyển, thêm, nhập, đổi bàn và bàn mới đúng dãy.
-- Mọi tên người đều là giả. Chủ quán nguoi9@thu.test, thu ngân nguoi10@thu.test, nhân viên nguoi11@thu.test, mật khẩu như dòng MK trong web.sh.
-- Chạy lại bất cứ lúc nào: dọn bàn đang ngồi + khách đặt của quán mẫu này rồi tạo mới quanh giờ hiện tại:
--   docker exec -i -e PGPASSWORD=thu-tai-noi-bo mevo-tai-e-db psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q < scripts/thu-tai/du-lieu-thao-tac-ban.sql
DO $$
DECLARE
  q constant uuid := '10000000-0000-0000-0000-000000000002';
  chu constant uuid := '20000000-0000-0000-0000-000000000009';
  nhom uuid; r record; rid uuid; rs jsonb; sid uuid; den timestamptz;
  mon text[] := ARRAY['Gà đồi nướng','Lẩu riêu cua','Nem chua rán','Rau rừng xào tỏi','Bia hơi'];
  gia int[] := ARRAY[350000,320000,65000,55000,15000];
BEGIN
  INSERT INTO auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,recovery_token,email_change,email_change_token_new)
    SELECT '00000000-0000-0000-0000-000000000000',('20000000-0000-0000-0000-0000000000'||lpad(g::text,2,'0'))::uuid,'authenticated','authenticated','nguoi'||g||'@thu.test',
           extensions.crypt('thu-tai-1234',extensions.gen_salt('bf')),now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','' FROM generate_series(9,11) g
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO mevo_operators(user_id,store_id,role,is_active,display_name) VALUES
    (chu,q,'store_owner',true,'Chủ quán mẫu'), ('20000000-0000-0000-0000-000000000010',q,'store_cashier',true,'Thu ngân mẫu'),
    ('20000000-0000-0000-0000-000000000011',q,'store_staff',true,'Nhân viên mẫu')
  ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO store_workflow_settings(store_id,kitchen_release_policy,staff_order_release_policy,reservations_enabled,reservation_preorder_enabled,takeaway_enabled,shipping_enabled,table_session_idle_timeout_minutes)
    VALUES (q,'pos_confirmation','pos_confirmation',true,true,false,false,360)
  -- Dòng này có sẵn từ lúc tạo quán với mặc định khác, nên phải ghi đè cho khớp cài đặt thật của Yên Garden (không màn Bếp, không mang về / ship).
  ON CONFLICT (store_id) DO UPDATE SET kitchen_release_policy='pos_confirmation', staff_order_release_policy='pos_confirmation',
    reservations_enabled=true, reservation_preorder_enabled=true, takeaway_enabled=false, shipping_enabled=false;

  IF NOT EXISTS (SELECT 1 FROM table_areas WHERE store_id=q) THEN
    INSERT INTO table_areas(store_id,name,sort_order) VALUES (q,'VIP',0),(q,'Trong nhà',1),(q,'Sân trung tâm',2),(q,'Vườn thông',3);
    INSERT INTO tables(store_id,table_number,area_id,pos_x,pos_y)
      SELECT q, c.chu||n, (SELECT id FROM table_areas WHERE store_id=q AND name=c.khu), c.cot, n-c.tu
        FROM (VALUES ('V','VIP',0,1,3),('N','Trong nhà',1,1,6),('N','Trong nhà',2,7,11),('S','Sân trung tâm',3,11,15),
                     ('S','Sân trung tâm',4,21,25),('S','Sân trung tâm',5,31,34),('T','Vườn thông',6,1,4),('T','Vườn thông',7,5,8)) c(chu,khu,cot,tu,den),
             generate_series(c.tu,c.den) n;
    UPDATE stores SET name='Quán mẫu kiểu Yên Garden', table_layout_mode='canvas',
      table_layout_lines='[{"dir":"v","at":1,"from":0,"to":5},{"dir":"v","at":3,"from":0,"to":5},{"dir":"v","at":6,"from":0,"to":5}]' WHERE id=q;
    INSERT INTO menu_categories(store_id,name,sort_order) VALUES (q,'Món',1) RETURNING id INTO nhom;
    INSERT INTO menu_items(store_id,category_id,name,price,sort_order) SELECT q,nhom,mon[i],gia[i],i FROM generate_subscripts(mon,1) i;
  END IF;

  -- Dọn lượt trước.
  PERFORM set_config('session_replication_role','replica',true);
  UPDATE orders SET status='cancelled' WHERE store_id=q AND status IN ('pending','confirmed');
  UPDATE session_tables SET is_open=false WHERE session_id IN (SELECT id FROM table_sessions WHERE store_id=q);
  UPDATE table_sessions SET status='closed', closed_at=now(), close_reason='staff_reset' WHERE store_id=q AND status='open';
  UPDATE reservation_tables SET released_at=now() WHERE store_id=q AND released_at IS NULL;
  UPDATE reservations SET status='cancelled_by_store' WHERE store_id=q AND status IN ('confirmed','pending','change_requested');
  PERFORM set_config('session_replication_role','origin',true);

  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',chu,'role','authenticated')::text,true), set_config('request.jwt.claim.sub',chu::text,true);

  -- Bàn đang ngồi: S31, S33, N1, V1 (có giảm giá), mâm T1 + T2.
  FOR r IN SELECT * FROM (VALUES ('S31','Chú Vinh',2),('S33','Chị Lan',1),('N1',NULL,1),('V1','Anh Phúc',3),('T1','Cô Hạnh',2)) v(ban,ten,sl) LOOP
    rs := staff_create_order((SELECT id FROM tables WHERE store_id=q AND table_number=r.ban),
      (SELECT jsonb_agg(jsonb_build_object('menu_item_id',id,'quantity',r.sl)) FROM menu_items WHERE store_id=q AND name=ANY(mon[1:3])),'cash',gen_random_uuid());
    PERFORM pos_confirm_order((rs->>'order_id')::uuid);
    SELECT session_id INTO sid FROM orders WHERE id=(rs->>'order_id')::uuid;
    UPDATE table_sessions SET customer_name=r.ten WHERE id=sid;
    IF r.ban='T1' THEN PERFORM add_table_to_session(sid,(SELECT id FROM tables WHERE store_id=q AND table_number='T2')); END IF;
    IF r.ban='V1' THEN UPDATE table_sessions SET bill_discount_type='percent', bill_discount_value=10 WHERE id=sid; END IF;
  END LOOP;

  -- Khách đặt hôm nay (không quá 23:45): Chị Hoa có món đã in phiếu; Bà Tư đặt muộn nên bàn T5 vẫn dùng được trước đó.
  FOR r IN SELECT * FROM (VALUES (40,'Chị Hoa',6,ARRAY['S34'],true),(60,'Anh Nam',4,ARRAY['S25'],false),(75,'Anh Ba',10,ARRAY['S21','S22'],false),(300,'Bà Tư',5,ARRAY['T5'],false)) v(phut,ten,khach,ban,co_mon) LOOP
    rid := gen_random_uuid();
    den := LEAST(date_trunc('minute',now())+r.phut*interval '1 minute', ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + time '23:45') AT TIME ZONE 'Asia/Ho_Chi_Minh');
    PERFORM set_config('session_replication_role','replica',true); -- bỏ luật "đặt bàn phải bắt đầu từ pending"
    INSERT INTO reservations(id,store_id,status,customer_name,customer_phone,party_size,arrival_at,client_request_id,customer_token_hash,minimum_advance_minutes,booking_horizon_days,slot_interval_minutes,default_table_capacity,planning_hold_minutes,reservation_preorder_edit_cutoff_minutes)
    VALUES (rid,q,'confirmed',r.ten,'0900000000',r.khach,den,gen_random_uuid(),repeat('0',64),30,7,30,6,120,30);
    INSERT INTO reservation_tables(reservation_id,table_id,store_id,hold_starts_at,hold_ends_at)
      SELECT rid,id,q,den-interval '60 minutes',den+interval '120 minutes' FROM tables WHERE store_id=q AND table_number=ANY(r.ban);
    PERFORM set_config('session_replication_role','origin',true);
    IF r.co_mon THEN
      rs := pos_save_reservation_preorder(rid,(SELECT jsonb_agg(jsonb_build_object('menu_item_id',id,'quantity',2,'note',NULL,'variant_id',NULL,'topping_ids','[]'::jsonb)) FROM menu_items WHERE store_id=q AND name=ANY(mon[1:2])),NULL,0,gen_random_uuid());
      PERFORM release_reservation_preorder((rs->>'order_id')::uuid,1,gen_random_uuid());
      PERFORM request_reservation_preorder_print((rs->>'order_id')::uuid,1,'original',gen_random_uuid(),NULL);
    END IF;
  END LOOP;
END $$;
SELECT 'bàn '||count(*) FROM tables WHERE store_id='10000000-0000-0000-0000-000000000002' UNION ALL
SELECT 'đang ngồi '||count(*) FROM table_sessions WHERE store_id='10000000-0000-0000-0000-000000000002' AND status='open' UNION ALL
SELECT 'khách đặt '||count(*) FROM reservations WHERE store_id='10000000-0000-0000-0000-000000000002' AND status='confirmed';
