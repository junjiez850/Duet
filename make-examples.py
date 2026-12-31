from pathlib import Path
from datetime import date
from docx import Document
from pptx import Presentation
from openpyxl import Workbook
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
import os,csv
out=Path('build/examples')
out.mkdir(parents=True,exist_ok=True)
d=Document()
d.add_heading('社区书店调研',0)
d.add_paragraph('计划在周五傍晚开展读书会，邀请 24 位读者。')
t=d.add_table(rows=1,cols=2)
t.cell(0,0).text='活动'
t.cell(0,1).text='预算 360 元'
d.save(out/'活动资料.docx')
prs=Presentation()
for title,content in [('第一场','阅读计划'),('第二场','活动复盘')]:
    slide=prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text=title
    slide.placeholders[1].text=content
prs.save(out/'流程.pptx')
wb=Workbook()
ws=wb.active;ws.title='排期'
ws.append(['日期','场地','上座率','预算'])
ws.append([date(2026,11,5),'一楼',0.55,120])
ws['C2'].number_format='0.00%'
ws['D3']='=SUM(D2:D2)'
wb.create_sheet('经费').append(['材料',91.5])
s=wb.create_sheet('不导出');s.append(['NEVER-EXPORT']);s.sheet_state='hidden'
wb.save(out/'排期.xlsx')
pdfmetrics.registerFont(UnicodeCIDFont('STSong-Light'))
cn=canvas.Canvas(str(out/'文字测试.pdf'),pagesize=(595,842))
cn.setFont('STSong-Light',24)
cn.drawString(40,750,'社区书店阅读计划')
cn.showPage()
cn.setFont('Helvetica',20)
cn.drawString(50,700,'Second page: 4826')
cn.save()
im=out/'海报.png'
if im.exists():
    cn=canvas.Canvas(str(out/'扫描测试.pdf'),pagesize=(660,300))
    cn.drawImage(str(im),0,0,660,300)
    cn.save()
(out/'要点.txt').write_text('活动要点\n1. 参加人数为二十四人。\n2. 提问环节留十分钟。',encoding='gb18030')
(out/'简介.md').write_text('## 活动简介\n发起一次关于城市记忆的阅读小组。',encoding='utf-8')
(out/'示例.csv').write_text('产品,销量,备注\n方案A,28,社区\n方案B,41,书店',encoding='utf-8-sig')
(out/'无法解析.docx').write_bytes(b'NOT A ZIP')
(out/'空文件.md').write_bytes(b'')
(out/'长文.txt').write_text('第1段文字示例\n'*26000,encoding='utf-8')
