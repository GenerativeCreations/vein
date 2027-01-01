"""A workbook with charts of many kinds and a picture, for trying what lies over the cells."""
import sys
from openpyxl import Workbook
from openpyxl.chart import *
from openpyxl.chart.label import DataLabelList
from openpyxl.drawing.image import Image
from PIL import Image as P
to = sys.argv[1] + '/'
w = Workbook(); s = w.active; s.title = 'My sales'
for r in [['Month', 'North', 'South', 'Share'], ['Jan', 120, 80, .1], ['Feb', 150, 95, .3], ['Mar', 90, 130, .2], ['Apr', 210, 160, .4]]: s.append(r)
for r in s['D2:D5']: r[0].number_format = '0%'
cats = Reference(s, min_col=1, min_row=2, max_row=5); two = Reference(s, min_col=2, max_col=3, min_row=1, max_row=5)
def put(c, at, title, data=two):
    c.title = title; c.add_data(data, titles_from_data=True); c.set_categories(cats); c.width, c.height = 11, 6.5; s.add_chart(c, at); return c
c = put(BarChart(), 'F1', 'Sales by month'); c.y_axis.title = 'Units'; c.x_axis.delete = c.y_axis.delete = False; c.series[0].graphicalProperties.solidFill = '7030A0'
l = LineChart(); l.add_data(Reference(s, min_col=4, min_row=1, max_row=5), titles_from_data=True); l.y_axis.axId = 200; l.y_axis.crosses = 'max'; l.y_axis.delete = False; c += l
c = put(BarChart(), 'M1', 'Stacked bars'); c.type = 'bar'; c.grouping = 'percentStacked'; c.overlap = 100; c.x_axis.delete = c.y_axis.delete = False
c = put(PieChart(), 'F16', 'Pie', Reference(s, min_col=2, min_row=1, max_row=5)); c.dataLabels = DataLabelList(); c.dataLabels.showVal = True
c = put(AreaChart(), 'M16', 'Area'); c.grouping = 'stacked'; c.x_axis.delete = c.y_axis.delete = False
x = ScatterChart(); x.title = 'Points'; x.width, x.height = 11, 6.5; x.x_axis.delete = x.y_axis.delete = False
q = Series(Reference(s, min_col=3, min_row=2, max_row=5), Reference(s, min_col=2, min_row=2, max_row=5), title='South against North'); q.marker.symbol = 'circle'; q.graphicalProperties.line.noFill = True; x.series.append(q); s.add_chart(x, 'F31')
put(RadarChart(), 'M31', 'Radar')
P.new('RGB', (160, 90), (40, 140, 90)).save(to + 'green.png'); s.add_image(Image(to + 'green.png'), 'A8')
w.create_sheet('Other')['A1'] = 5
w.save(to + 'charts.xlsx')
