# Lập bảng so sánh từ thư mục kết quả của chay.sh:  python scripts/thu-tai/bang.py <thư mục> a b c
import json,sys,os
sys.stdout.reconfigure(encoding="utf8")
R=sys.argv[1]
for m in sys.argv[2:]:
    rows=[json.loads(l) for l in open(f"{R}/{m}.jsonl",encoding="utf8")]
    may=[list(map(float,l.split())) for l in open(f"{R}/{m}-may.txt") if len(l.split())>=11]
    moc={}
    for r in rows:
        if r["moc"]=="bat_dau": moc[r["pha"]]=[r["luc"],None]
        if r["moc"]=="xong": moc[r["pha"]][1]=r["luc"]
    print("=====",m)
    for r in rows:
        if r["moc"]=="xong":
            a,b=moc[r["pha"]]; w=[x for x in may if a<=x[0]<=b]
            if len(w)<2: continue
            d=lambda i:w[-1][i]-w[0][i]; t=d(0)
            h=[x for x in rows if x["moc"]=="don_hien" and x["pha"]==r["pha"]]; h=h[0] if h else None
            T=r["theoTen"]; g=lambda k:T.get(k,"-")
            print(f'{r["pha"]:9} lượt/ph {r["luotPhut"]:5} KB/ph {r["kbPhut"]:6} p50 {r["p50"]} p95 {r["p95"]} p99 {r["p99"]} max {r["max"]} >800ms {r["cham800"]} lỗi {sum(r["loi"].values())} | chip {d(3)/1e4/t:.1f}% swap {max(x[2] for x in w)/1048576:.0f} chờ đĩa {100*d(5)/1e6/t:.1f}% chờ RAM {100*d(7)/1e6/t:.1f}% đọc lại {d(9)/t*60:.0f}/ph | POS {h and h["pos"]} NV {h and h["nv"]}')
            print("          trang",g("trang"),"| mở",g("list_open_table_sessions"),"| đọc phiên",g("read_open_sessions"),"| gọi món",g("staff_create_order"),"| xác nhận",g("pos_confirm_order"),"| in",g("print_agent_poll"),"| lỗi",r["loi"])
        if r["moc"]=="doi_chieu": print("         ",{k:r[k] for k in r if k!="moc"})
    for l in open(f"{R}/{m}-sql.txt",encoding="utf8"):
        if "TONG" in l or "wal->>" in l: print("         ",l.strip()[-40:])
    print("          lỗi DB:",[l.strip()[:90] for l in open(f"{R}/{m}-loi-db.txt",encoding="utf8") if "SQLERRM" not in l and "p_usename" not in l and "schema_migrations" not in l and '"postgres" does not' not in l])
