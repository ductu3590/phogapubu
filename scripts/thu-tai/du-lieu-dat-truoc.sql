-- Thêm cho bản thử của người test (mo-thu.sh): khách đặt HÔM NAY có món, và bàn hết hạn chưa thu. Tên người đều là giả.
-- Chạy lại được để có khách đặt mới quanh giờ hiện tại:
--   docker exec -i -e PGPASSWORD=thu-tai-noi-bo mevo-tai-e-db psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q < scripts/thu-tai/du-lieu-dat-truoc.sql
DO $$
DECLARE
  q constant uuid := '10000000-0000-0000-0000-000000000001';
  nhom uuid; b record; r record; rid uuid; oid uuid; rs jsonb; ngay int; dat text[] := ARRAY['Gà đồi nướng','Lẩu riêu cua','Nem chua rán','Rau rừng xào tỏi','Cá tầm nướng','Bò tơ nướng tảng'];
  g int;
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated"}',true),
          set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
  SELECT id INTO nhom FROM menu_categories WHERE store_id=q ORDER BY sort_order LIMIT 1;
  INSERT INTO menu_items(store_id,category_id,name,price,sort_order)
    SELECT q, nhom, dat[i], (ARRAY[350000,320000,65000,55000,420000,290000])[i], 500+i FROM generate_subscripts(dat,1) i
     WHERE NOT EXISTS (SELECT 1 FROM menu_items WHERE store_id=q AND name=dat[i]);

  -- Khách đặt quanh giờ này: trễ 20', còn 25', 55', 55', 85'.
  FOR r IN SELECT * FROM (VALUES
      (-20,'Anh Dũng',4,ARRAY['B50'],NULL::text,NULL::jsonb,false),
      (25,'Anh Minh',12,ARRAY['B51','B52'],'có 3 trẻ em, lấy thêm bát nhỏ','[["Gà đồi nướng",2,null],["Lẩu riêu cua",2,null],["Nem chua rán",3,null],["Rau rừng xào tỏi",2,null]]'::jsonb,true),
      (55,'Chị Hoa',6,ARRAY['B53'],NULL,'[["Gà đồi nướng",1,"ít cay"],["Cá tầm nướng",1,null],["Nem chua rán",1,null]]'::jsonb,true),
      (55,'Anh Quân',10,ARRAY['B54'],NULL,'[["Lẩu riêu cua",2,null],["Rau rừng xào tỏi",2,null],["Bò tơ nướng tảng",1,null]]'::jsonb,false),
      (85,'Cô Lan',8,ARRAY['B55'],NULL,NULL,false)) v(phut,ten,khach,ban,ghi_chu,mon,da_in)
  LOOP
    rid := gen_random_uuid();
    PERFORM set_config('session_replication_role','replica',true); -- bỏ luật "đặt bàn phải bắt đầu từ pending"
    UPDATE reservation_tables SET released_at=now() WHERE store_id=q AND released_at IS NULL
       AND table_id IN (SELECT id FROM tables WHERE store_id=q AND table_number=ANY(r.ban));
    UPDATE orders SET status='cancelled' WHERE order_source='reservation_preorder' AND status='pending'
       AND reservation_id IN (SELECT id FROM reservations WHERE store_id=q AND customer_name=r.ten AND session_id IS NULL);
    UPDATE reservations SET status='cancelled_by_store' WHERE store_id=q AND customer_name=r.ten AND status='confirmed';
    INSERT INTO reservations(id,store_id,status,customer_name,customer_phone,party_size,arrival_at,note,client_request_id,customer_token_hash,minimum_advance_minutes,booking_horizon_days,slot_interval_minutes,default_table_capacity,planning_hold_minutes,reservation_preorder_edit_cutoff_minutes)
    VALUES (rid,q,'confirmed',r.ten,'0900000000',r.khach,date_trunc('minute',now())+r.phut*interval '1 minute',r.ghi_chu,gen_random_uuid(),repeat('0',64),30,7,30,6,180,30);
    INSERT INTO reservation_tables(reservation_id,table_id,store_id,hold_starts_at,hold_ends_at) SELECT rid,id,q,now()+(r.phut-60)*interval '1 minute',now()+(r.phut+180)*interval '1 minute' FROM tables WHERE store_id=q AND table_number=ANY(r.ban);
    PERFORM set_config('session_replication_role','origin',true);
    IF r.mon IS NOT NULL THEN
      rs := pos_save_reservation_preorder(rid,(SELECT jsonb_agg(jsonb_build_object('menu_item_id',mi.id,'quantity',(m->>1)::int,'note',m->2,'variant_id',NULL,'topping_ids','[]'::jsonb))
             FROM jsonb_array_elements(r.mon) m JOIN menu_items mi ON mi.store_id=q AND mi.name=m->>0),NULL,0,gen_random_uuid());
      IF r.da_in THEN
        PERFORM release_reservation_preorder((rs->>'order_id')::uuid,1,gen_random_uuid());
        PERFORM request_reservation_preorder_print((rs->>'order_id')::uuid,1,'original',gen_random_uuid(),NULL);
      END IF;
    END IF;
  END LOOP;

  -- 9 bàn mở hôm qua / hôm kia, quá hạn, chưa thu.
  IF NOT EXISTS (SELECT 1 FROM table_sessions WHERE store_id=q AND close_reason='expired') THEN
    g := 0;
    FOR b IN SELECT id FROM tables WHERE store_id=q AND table_number BETWEEN 'B40' AND 'B48' ORDER BY table_number LOOP
      g := g+1; ngay := CASE WHEN g<=6 THEN 3 ELSE 1 END;
      rs := staff_create_order(b.id,(SELECT jsonb_agg(jsonb_build_object('menu_item_id',id,'quantity',g)) FROM menu_items WHERE store_id=q AND name=ANY(dat[1:3])),'cash',gen_random_uuid());
      oid := (rs->>'order_id')::uuid;
      PERFORM pos_confirm_order(oid);
      UPDATE orders SET created_at=now()-ngay*interval '1 day'+g*interval '7 minutes', created_by=NULL WHERE id=oid;
      UPDATE table_sessions SET opened_at=now()-ngay*interval '1 day'+g*interval '7 minutes', last_activity_at=now()-ngay*interval '1 day'+g*interval '7 minutes'
       WHERE id=(SELECT session_id FROM orders WHERE id=oid);
    END LOOP;
    PERFORM list_open_table_sessions(q); -- đóng các phiên vừa quá hạn
  END IF;
END $$;
