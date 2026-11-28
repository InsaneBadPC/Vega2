from pathlib import Path

src = Path('/home/ubuntu/upload/1ca88150-e2b1-11f1-83db-1dcee924cd58.png')
out_html = Path('/home/ubuntu/annotated_ui.html')
out_png = Path('/home/ubuntu/annotated_ui.png')

markers = [
('W01','panel','AI Agenti v akci','4.9','13.6'),
('W02','panel','Průběh úkolů','28.7','17.5'),
('W03','panel','Aktivní úkoly','45.8','17.5'),
('W04','panel','Využití systému','60.2','17.5'),
('W05','panel','Tok práce agentů','82.5','15.0'),
('W06','panel','AGENTI & SESSIONS','8.6','39.0'),
('W07','panel','Chat & Stream','29.8','39.0'),
('W08','panel','CODE DIFF','73.5','39.2'),
('W09','panel','TERMINÁL','73.2','58.0'),
('W10','panel','3D prostředí','7.2','89.0'),
('W11','panel','Hlasové ovládání','88.2','88.0'),
('B01','button','Přehled','35.0','11.3'),
('B02','button','Projekty (horní lišta)','42.3','11.3'),
('B03','button','Agenti (horní lišta)','49.1','11.3'),
('B04','button','Terminál (horní lišta)','56.0','11.3'),
('B05','button','Nastavení (horní lišta)','64.6','11.3'),
('C01','control','Online / stav připojení','77.9','7.1'),
('C02','control','Wi‑Fi stav','85.0','7.0'),
('C03','control','Monitor / displej','88.2','7.0'),
('C04','control','Síla signálu','91.3','7.0'),
('B06','button','Nová relace (+)','22.7','40.6'),
('B07','button','Aktivní agent','9.9','46.6'),
('B08','button','Kilo Code','10.4','52.8'),
('B09','button','Antigravity','10.4','59.0'),
('B10','button','Freebuff CLI','10.5','65.4'),
('B11','button','Historie sessions','11.0','71.7'),
('C05','control','Výběr streamu','65.0','40.8'),
('B12','button','Nástroje','32.5','66.4'),
('B13','button','Git','40.0','66.4'),
('B14','button','Soubory','48.1','66.4'),
('B15','button','Terminál (kontext)','56.2','66.4'),
('C06','control','Hlasový vstup / mikrofon','31.0','73.0'),
('C07','control','Textové vstupní pole','50.0','73.0'),
('B16','button','Odeslat zprávu','68.0','73.0'),
('C08','control','Shell / Bash výběr','91.3','58.0'),
('B17','button','Projekty (spodní lišta)','31.0','88.5'),
('B18','button','Agenti (spodní lišta)','39.3','88.5'),
('B19','button','Chat (spodní lišta)','46.0','88.5'),
('B20','button','Diffy (spodní lišta)','54.1','88.5'),
('B21','button','Terminál (spodní lišta)','61.9','88.5'),
('B22','button','Nastavení VR','69.9','88.5'),
('C09','control','Čas a datum','15.9','6.3'),
('C10','control','Počasí / teplota','24.5','6.3'),
('C11','control','Zavřít okno W01','24.7','18.0'),
('C12','control','Zavřít okno W02','41.4','18.0'),
('C13','control','Zavřít okno W03','54.4','18.0'),
('C14','control','Zavřít okno W04','70.5','18.0'),
('C15','control','Zavřít okno W05','92.3','15.7'),
('C16','control','Zavřít okno W08','93.1','39.0'),
]

legend = [
('W','Okna a panely','W01–W05 horní stavové panely; W06–W09 pracovní plocha; W10–W11 doplňkové ovládací panely.'),
('B','Tlačítka','Spouštějí navigaci, výběr agenta, otevření nástroje nebo odeslání akce.'),
('C','Ovládací prvky','Stavové indikátory, rozbalovací nabídky, vstupní pole, mikrofon a zavírací ovládání.'),
]

desc = {
'W01':'Stav agentů: zobrazuje, zda je aktivní agent a krátkou instrukci ke spuštění práce.',
'W02':'Graf průběhu úkolů; slouží ke sledování vývoje a zatížení úloh v čase.',
'W03':'Seznam aktivních úkolů s kruhovými indikátory a řádky úloh.',
'W04':'Monitor využití systémových zdrojů: CPU, RAM a GPU.',
'W05':'Síťový diagram toku práce mezi agenty a centrálním pracovním uzlem.',
'W06':'Seznam agentů a relací; volba pracovního agenta nebo historie relací.',
'W07':'Hlavní chat a stream výstupu agenta; obsahuje nástroje a pole pro zadání příkazu.',
'W08':'Panel CODE DIFF; zobrazuje změny projektu, pokud nějaké existují.',
'W09':'Integrovaný terminál pro příkazy shellu; aktuálně nastavený na Bash.',
'W10':'Přepínač 3D prostředí a prostorového ovládání myší.',
'W11':'Hlasové ovládání; umožňuje zadávat příkazy řečí.',
'B01':'Otevře hlavní přehled dashboardu.', 'B02':'Otevře projekty.', 'B03':'Otevře seznam agentů.', 'B04':'Otevře terminál.', 'B05':'Otevře nastavení.',
'C01':'Indikace online stavu a připravenosti systému.', 'C02':'Indikace bezdrátového připojení.', 'C03':'Indikace připojeného displeje.', 'C04':'Indikace síly signálu.',
'B06':'Vytvoří novou relaci nebo přidá agenta.', 'B07':'Vybere aktuálního výchozího agenta.', 'B08':'Spustí relaci Kilo Code.', 'B09':'Spustí relaci Antigravity.', 'B10':'Spustí relaci Freebuff CLI.', 'B11':'Otevře historii předchozích relací.',
'C05':'Rozbalovací výběr aktuálního streamu nebo kanálu.', 'B12':'Rozbalí nabídku nástrojů.', 'B13':'Otevře akce Git.', 'B14':'Otevře prohlížeč souborů.', 'B15':'Otevře terminál z kontextu chatu.',
'C06':'Aktivuje hlasový vstup.', 'C07':'Textové pole pro zadání příkazu nebo zprávy.', 'B16':'Odešle zadanou zprávu agentovi.', 'C08':'Volba shellu, zde Bash.',
'B17':'Přepne do projektů ve spodní navigaci.', 'B18':'Přepne do agentů.', 'B19':'Přepne do chatu.', 'B20':'Přepne do zobrazení rozdílů kódu.', 'B21':'Přepne do terminálu.', 'B22':'Otevře nastavení VR.',
'C09':'Zobrazuje aktuální čas a datum.', 'C10':'Zobrazuje počasí a teplotu pro lokalitu.', 'C11':'Zavře panel W01.', 'C12':'Zavře panel W02.', 'C13':'Zavře panel W03.', 'C14':'Zavře panel W04.', 'C15':'Zavře panel W05.', 'C16':'Zavře panel W08.'
}

marker_html='\n'.join(f'<div class="marker {kind}" style="left:{x}%;top:{y}%" title="{mid}: {label}"><span>{mid}</span></div>' for mid,kind,label,x,y in markers)
rows=[]
for mid,kind,label,x,y in markers:
    rows.append(f'<tr><td class="id {kind}">{mid}</td><td><b>{label}</b><br><span class="small">{desc[mid]}</span></td></tr>')

html=f'''<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>Anotace UI – Insane AI Agent VR</title>
<style>
*{{box-sizing:border-box}} body{{margin:0;background:#071326;color:#eaf7ff;font-family:Arial,Helvetica,sans-serif}} main{{width:1672px;margin:0 auto;padding:20px 20px 34px;background:linear-gradient(180deg,#0b1830,#061022)}} h1{{font-size:30px;margin:0 0 8px;color:#7fe7ff;letter-spacing:.3px}} .subtitle{{font-size:16px;color:#b9d5e8;margin-bottom:18px}} .figure{{position:relative;width:1632px;border:2px solid #1e8dd0;border-radius:14px;overflow:hidden;box-shadow:0 0 28px #057cff55}} .figure img{{display:block;width:100%;height:auto}} .marker{{position:absolute;transform:translate(-50%,-50%);z-index:3;width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:11px;color:#061021;border:2px solid #fff;box-shadow:0 0 0 3px #071326aa,0 0 12px #00d9ff;white-space:nowrap}} .marker.panel{{background:#ffd166}} .marker.button{{background:#69f0ae}} .marker.control{{background:#ff8fab}} .legend{{margin-top:22px;background:#0c2038;border:1px solid #1e8dd0;border-radius:14px;padding:18px 20px}} h2{{color:#7fe7ff;font-size:22px;margin:0 0 10px}} .key{{display:flex;gap:24px;margin:0 0 16px;color:#d5e7f4}} .key span{{padding:4px 10px;border-radius:7px;color:#061021;font-weight:700}} .key .kpanel{{background:#ffd166}} .key .kbutton{{background:#69f0ae}} .key .kcontrol{{background:#ff8fab}} table{{width:100%;border-collapse:collapse;table-layout:fixed}} td{{border-top:1px solid #234765;padding:8px 10px;vertical-align:top;font-size:15px}} td.id{{width:82px;font-weight:800;text-align:center;border-radius:5px}} td.id.panel{{color:#061021;background:#ffd166}} td.id.button{{color:#061021;background:#69f0ae}} td.id.control{{color:#061021;background:#ff8fab}} .small{{color:#b9d5e8;line-height:1.3}} .cols{{columns:2;column-gap:28px}} .rowblock{{break-inside:avoid;margin-bottom:0}} .note{{margin-top:14px;color:#91b6cf;font-size:13px}}
</style></head><body><main><h1>Anotace rozhraní — Insane AI Agent VR</h1><div class="subtitle">Jednoznačná ID prvků: W = okno/panel, B = tlačítko, C = další ovládací prvek. Čísla odpovídají legendě.</div><div class="figure"><img src="{src.as_uri()}" alt="Původní rozhraní s ID značkami">{marker_html}</div><section class="legend"><h2>Legenda</h2><div class="key"><div><span class="kpanel">Wxx</span> okna a panely</div><div><span class="kbutton">Bxx</span> tlačítka</div><div><span class="kcontrol">Cxx</span> ovládací prvky</div></div><div class="cols">{''.join('<div class="rowblock"><table>'+r+'</table></div>' for r in rows)}</div><div class="note">Poznámka: ID jsou nově zavedené stabilní identifikátory pro tento obrázek; původní vizuál a texty rozhraní zůstávají zachovány.</div></section></main></body></html>'''
out_html.write_text(html, encoding='utf-8')
print(out_html)
