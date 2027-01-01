"""A deck with a bit of everything, made by python-pptx."""
import sys, io
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.dml import MSO_THEME_COLOR as TC, MSO_LINE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR, MSO_AUTO_SIZE
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.chart.data import CategoryChartData, XyChartData
from pptx.enum.chart import XL_CHART_TYPE as X, XL_LEGEND_POSITION as LP
from PIL import Image, ImageDraw
D=sys.argv[1]
im=Image.new('RGB',(600,400),(70,130,180)); d=ImageDraw.Draw(im); d.ellipse((150,50,450,350),fill=(250,200,60)); d.rectangle((0,360,600,400),fill=(40,90,40)); b=io.BytesIO(); im.save(b,'PNG'); 
p=Presentation(); p.slide_width=Inches(13.333); p.slide_height=Inches(7.5)
s=p.slides.add_slide(p.slide_layouts[0]); s.shapes.title.text='Quarterly review'; s.placeholders[1].text='What we learned\nand what comes next'
s.notes_slide.notes_text_frame.text='Say hello first.'
s=p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text='Points to make'; tf=s.placeholders[1].text_frame; tf.text='First point'
for l,t in ((1,'Under it, a second level that is long enough to run over the end of the line and so wrap to the next one, as they do'),(2,'Third level'),(0,'Second point')):
  q=tf.add_paragraph(); q.text=t; q.level=l
q=tf.add_paragraph(); r=q.add_run(); r.text='Bold '; r.font.bold=True; r=q.add_run(); r.text='red '; r.font.color.rgb=RGBColor(200,0,0); r=q.add_run(); r.text='large'; r.font.size=Pt(44)
s=p.slides.add_slide(p.slide_layouts[6])
def box(x,y,w,h,shape=MSO_SHAPE.ROUNDED_RECTANGLE,text=''):
  a=s.shapes.add_shape(shape,Inches(x),Inches(y),Inches(w),Inches(h)); a.text_frame.text=text; return a
a=box(.5,.5,3,1.2,text='Theme look')
a=box(4,.5,3,1.2,text='Gradient'); a.fill.gradient(); a.fill.gradient_angle=0
a=box(7.5,.5,2.5,1.2,MSO_SHAPE.OVAL,'No fill'); a.fill.background(); a.line.color.rgb=RGBColor(0,120,0); a.line.width=Pt(4); a.line.dash_style=MSO_LINE.DASH; a.text_frame.paragraphs[0].runs[0].font.color.theme_color=TC.TEXT_1
a=box(10.5,.4,2,1.4,MSO_SHAPE.STAR_5_POINT); a.rotation=20
s.shapes.add_picture(io.BytesIO(b.getvalue()),Inches(.5),Inches(2.2),Inches(3))
a=s.shapes.add_picture(io.BytesIO(b.getvalue()),Inches(4),Inches(2.2),Inches(2),Inches(2)); a.crop_left=.2; a.crop_right=.2
c=s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT,Inches(6.5),Inches(2.2),Inches(9),Inches(4)); c.line.width=Pt(3)
c=s.shapes.add_connector(MSO_CONNECTOR.ELBOW,Inches(9.5),Inches(2.2),Inches(12),Inches(4)); 
t=s.shapes.add_textbox(Inches(.5),Inches(4.8),Inches(4),Inches(1.5)); t.text_frame.word_wrap=True; t.text_frame.text='A text box that has quite a few words in it so that they have to wrap.'; t.text_frame.paragraphs[0].alignment=PP_ALIGN.JUSTIFY; t.text_frame.paragraphs[0].runs[0].font.size=Pt(20); t.text_frame.paragraphs[0].runs[0].font.name='Georgia'
g=s.shapes.add_group_shape(); g.shapes.add_shape(MSO_SHAPE.HEXAGON,Inches(6),Inches(5),Inches(1.5),Inches(1.5)); g.shapes.add_shape(MSO_SHAPE.CHEVRON,Inches(8),Inches(5),Inches(1.5),Inches(1.5)); g.rotation=10
s=p.slides.add_slide(p.slide_layouts[5]); s.shapes.title.text='A table'
t=s.shapes.add_table(5,4,Inches(1),Inches(1.8),Inches(11),Inches(3)).table
for r in range(5):
  for c in range(4): t.cell(r,c).text=('Head %d'%c) if r==0 else str(r*c*10)
t.cell(1,1).merge(t.cell(2,2)); t.cell(3,3).fill.solid(); t.cell(3,3).fill.fore_color.rgb=RGBColor(255,220,0)
s=p.slides.add_slide(p.slide_layouts[6])
cd=CategoryChartData(); cd.categories=['Q1','Q2','Q3','Q4']; cd.add_series('North',(12,18,9,22)); cd.add_series('South',(8,11,15,13))
for i,(k,x,y) in enumerate(((X.COLUMN_CLUSTERED,.3,.3),(X.LINE_MARKERS,6.8,.3),(X.BAR_STACKED,.3,3.9))):
  ch=s.shapes.add_chart(k,Inches(x),Inches(y),Inches(6.2),Inches(3.4),cd).chart; ch.has_legend=True; ch.legend.position=LP.BOTTOM; ch.legend.include_in_layout=False
cd=CategoryChartData(); cd.categories=['A','B','C']; cd.add_series('Share',(3,5,2)); ch=s.shapes.add_chart(X.PIE,Inches(6.8),Inches(3.9),Inches(6.2),Inches(3.4),cd).chart; ch.has_title=True; ch.chart_title.text_frame.text='Shares'
p.save(D+'/deck.pptx')
