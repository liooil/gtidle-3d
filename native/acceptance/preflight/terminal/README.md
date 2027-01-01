# 独立发布 EXE 只读输出节选

开发时钟预演输入，发布版只读加载。下列各行取自标准输出。省略冗长的设备 JSON 和无关支线，完整原文见同名文本。流量计均为累计值。

## 矿机与矿仓

### [05-mine-frame](05-mine-frame.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 78920.0 秒 clear  {"clicks":6852,"gathered":77774,"crafted":6292}
官方进度 21/51（非可选）  主线 16/34  全节点 22/64  moonLanded=false  下一目标 lv-processing 电动加工与组装
d175 lvMiner 基础采矿机 #dig 等待钻杆或矿源 {"x":-160,"y":160,"w":240,"h":560,"fitted":true}
c174 largeChest 大箱子 #mineStock 空转 {"x":-400,"y":160,"w":240,"h":560,"fitted":true}
~~~

### [05-mine-shift](05-mine-shift.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 79520.0 秒 clear  {"clicks":6852,"gathered":77774,"crafted":6292}
官方进度 21/51（非可选）  主线 16/34  全节点 22/64  moonLanded=false  下一目标 lv-processing 电动加工与组装
dig 10000.0 EU  蒸汽 0 mB
c174 largeChest 大箱子 #mineStock 空转 {"x":-400,"y":160,"w":240,"h":560,"fitted":true}
e64 d63 → d61 water 累计 31890 mB
e167 d63 → d166 water 累计 16356 mB
e168 d160 → d140 steam 累计 201601 mB
e176 d175 → c174 items 累计 81 件
d175 lvMiner 采矿 75 周期  10000 EU
~~~

## 值班前后，供水、原油与电网

### [11-watch-ready](11-watch-ready.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 2023603.0 秒 clear  {"clicks":25636,"gathered":136613,"crafted":582026}
官方进度 49/51（非可选）  主线 32/34  全节点 51/64  moonLanded=false  下一目标 launch 部署与加注
dig 10000.0 EU  蒸汽 0 mB
deepmine 20000.0 EU  蒸汽 0 mB
LCR 80000.0 EU  蒸汽 0 mB
d364 pumpLV 基础泵 #oilwell 输出空间不足 {"x":1680,"y":720,"w":240,"h":560,"fitted":true}
d160 steelBoiler 高压燃煤锅炉 #west 产汽中 {"x":2160,"y":80,"w":240,"h":560,"fitted":true}
d1470 lvDistillery 基础蒸馏室 #oilStill 运行中 {"x":5280,"y":1280,"w":240,"h":560,"fitted":true}
e64 d63 → d61 water 累计 140358 mB
e167 d63 → d166 water 累计 1467265 mB
e168 d160 → d140 steam 累计 389997234 mB
e366 d364 → c362 oil 累计 21464258 mB
e523 d483 → c481 items 累计 383 件
e728 d427 → d701 gas 累计 2991127 mB
e845 c683 → d420 items 累计 72 件
e1478 c362 → d1470 oil 累计 2737800 mB
e1841 d1460 → c1835 nitroFuel 累计 10000 mB
e1844 d1470 → c1842 sulfuricHeavyFuel 累计 8040 mB
e1845 d1470 → c1843 sulfuricHeavyFuel 累计 8470 mB
e1846 d420 → d574 items 累计 4 件
d175 lvMiner 采矿 213879 周期  10000 EU
d699 mvMiner 采矿 43788 周期  20000 EU
~~~

### [11-watch](11-watch.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 2024203.0 秒 clear  {"clicks":25636,"gathered":136613,"crafted":582668}
官方进度 49/51（非可选）  主线 32/34  全节点 51/64  moonLanded=false  下一目标 launch 部署与加注
dig 9984.0 EU  蒸汽 0 mB
deepmine 20000.0 EU  蒸汽 0 mB
LCR 80000.0 EU  蒸汽 0 mB
d364 pumpLV 基础泵 #oilwell 运行中 {"x":1680,"y":720,"w":240,"h":560,"fitted":true}
d160 steelBoiler 高压燃煤锅炉 #west 产汽中 {"x":2160,"y":80,"w":240,"h":560,"fitted":true}
d1470 lvDistillery 基础蒸馏室 #oilStill 运行中 {"x":5280,"y":1280,"w":240,"h":560,"fitted":true}
e64 d63 → d61 water 累计 140358 mB
e167 d63 → d166 water 累计 1468187 mB
e168 d160 → d140 steam 累计 390179689 mB
e366 d364 → c362 oil 累计 21497158 mB
e523 d483 → c481 items 累计 443 件
e728 d427 → d701 gas 累计 2993836 mB
e845 c683 → d420 items 累计 102 件
e1478 c362 → d1470 oil 累计 2757800 mB
e1841 d1460 → c1835 nitroFuel 累计 10000 mB
e1844 d1470 → c1842 sulfuricHeavyFuel 累计 8040 mB
e1845 d1470 → c1843 sulfuricHeavyFuel 累计 14470 mB
e1846 d420 → d574 items 累计 64 件
d175 lvMiner 采矿 213954 周期  9984 EU
d699 mvMiner 采矿 43938 周期  20000 EU
~~~

### [11-watch-reload](11-watch-reload.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 2024803.0 秒 clear  {"clicks":25636,"gathered":136613,"crafted":583397}
官方进度 49/51（非可选）  主线 32/34  全节点 51/64  moonLanded=false  下一目标 launch 部署与加注
dig 9992.0 EU  蒸汽 0 mB
deepmine 20000.0 EU  蒸汽 0 mB
LCR 80000.0 EU  蒸汽 0 mB
d364 pumpLV 基础泵 #oilwell 输出空间不足 {"x":1680,"y":720,"w":240,"h":560,"fitted":true}
d160 steelBoiler 高压燃煤锅炉 #west 产汽中 {"x":2160,"y":80,"w":240,"h":560,"fitted":true}
d1470 lvDistillery 基础蒸馏室 #oilStill 运行中 {"x":5280,"y":1280,"w":240,"h":560,"fitted":true}
e64 d63 → d61 water 累计 140358 mB
e167 d63 → d166 water 累计 1469312 mB
e168 d160 → d140 steam 累计 390359689 mB
e366 d364 → c362 oil 累计 21534308 mB
e523 d483 → c481 items 累计 503 件
e728 d427 → d701 gas 累计 2996545 mB
e845 c683 → d420 items 累计 132 件
e1478 c362 → d1470 oil 累计 2777800 mB
e1841 d1460 → c1835 nitroFuel 累计 10000 mB
e1844 d1470 → c1842 sulfuricHeavyFuel 累计 12510 mB
e1845 d1470 → c1843 sulfuricHeavyFuel 累计 16000 mB
e1846 d420 → d574 items 累计 124 件
d175 lvMiner 采矿 214029 周期  9992 EU
d699 mvMiner 采矿 44088 周期  20000 EU
~~~

## 洁净室与工作站

### [09-cleanroom](09-cleanroom.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 928668.0 秒 clear  {"clicks":16658,"gathered":115342,"crafted":171077}
官方进度 39/51（非可选）  主线 27/34  全节点 41/64  moonLanded=false  下一目标 hv-chips 塑料电路与工作站
d1002 cleanroom 洁净室 · 5×5×4 #clean 洁净度 100.0% · 4.00 EU/t {"x":4880,"y":160,"w":240,"h":460,"fitted":true}
clean 15996.0 EU  蒸汽 0 mB
~~~

### [09-workstations](09-workstations.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 1076868.0 秒 clear  {"clicks":18448,"gathered":119431,"crafted":219609}
官方进度 40/51（非可选）  主线 27/34  全节点 42/64  moonLanded=false  下一目标 hv-computers 航天所需计算能力
d1002 cleanroom 洁净室 · 5×5×4 #clean 洁净度 100.0% · 4.00 EU/t {"x":4880,"y":160,"w":240,"h":460,"fitted":true}
d1061 mvCircuitAssembler 进阶电路组装机 # 空转 {"x":7760,"y":-400,"w":240,"h":560,"fitted":true}
circuitEV 工作站 ×6
~~~

### [09-mainframes](09-mainframes.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 1103548.0 秒 clear  {"clicks":18700,"gathered":119497,"crafted":224704}
官方进度 41/51（非可选）  主线 28/34  全节点 43/64  moonLanded=false  下一目标 hv-components 高压零件
d1002 cleanroom 洁净室 · 5×5×4 #clean 洁净度 100.0% · 4.00 EU/t {"x":4880,"y":160,"w":240,"h":460,"fitted":true}
circuitIV 主机 ×2
~~~

## 航天备料与专罐

### [10-lunar-plates](10-lunar-plates.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 1720398.0 秒 clear  {"clicks":21731,"gathered":134694,"crafted":481952}
官方进度 43/51（非可选）  主线 29/34  全节点 45/64  moonLanded=false  下一目标 nasa NASA 工作台
d1342 implosionCompressor 内爆压缩机 #imploder 空转 {"x":6160,"y":720,"w":300,"h":640,"fitted":true}
heavyDutyPlateT1 重型装甲板 ×37
stainlessSteelTinyDust 不锈钢小撮粉 ×37
~~~

### [11-pad](11-pad.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 1835188.0 秒 clear  {"clicks":21731,"gathered":134694,"crafted":542722}
官方进度 44/51（非可选）  主线 29/34  全节点 46/64  moonLanded=false  下一目标 nasa NASA 工作台
rocketEngine 1阶火箭引擎 ×2
launchPad 火箭发射平台 ×9
heavyDutyPlateT1 重型装甲板 ×13
~~~

### [11-nasa](11-nasa.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 1999518.0 秒 clear  {"clicks":25636,"gathered":136613,"crafted":577363}
官方进度 46/51（非可选）  主线 30/34  全节点 48/64  moonLanded=false  下一目标 rocket-parts 箭体、尾鳍与引擎
d1796 nasaWorkbench NASA工作台 # 空转 无卡片
landerModule 1阶登陆舱 ×1
rocketControlComputerT1 1阶火箭控制电脑 ×1
~~~

### [11-fuel](11-fuel.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 2023233.0 秒 clear  {"clicks":25636,"gathered":136613,"crafted":581948}
官方进度 49/51（非可选）  主线 32/34  全节点 51/64  moonLanded=false  下一目标 launch 部署与加注
d1460 largeChemicalReactor 大型化学反应釜 #LCR 空转 {"x":4960,"y":1280,"w":300,"h":640,"fitted":true}
c1835 glassTank 储罐 #propellant 空转 {"x":8480,"y":160,"w":240,"h":460,"fitted":true}
{"phase":"idle","fuel":0,"rocketInstalled":false,"padInstalled":false,"countdown":0,"ticks":0,"height":64,"fraction":0,"moonLanded":false,"wither":null}
库存 平台 9/9 火箭 1/1 燃料 10000 mB
e64 d63 → d61 water 累计 140358 mB
e167 d63 → d166 water 累计 1467247 mB
e168 d160 → d140 steam 累计 389948583 mB
e366 d364 → c362 oil 累计 21461058 mB
e523 d483 → c481 items 累计 381 件
e728 d427 → d701 gas 累计 2990610 mB
e845 c683 → d420 items 累计 69 件
e1478 c362 → d1470 oil 累计 2736100 mB
e1841 d1460 → c1835 nitroFuel 累计 10000 mB
d175 lvMiner 采矿 213833 周期  10000 EU
d699 mvMiner 采矿 43776 周期  20000 EU
~~~

## 安装、发射与着陆

### [11-ready-to-launch](11-ready-to-launch.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 2024803.0 秒 clear  {"clicks":25636,"gathered":136613,"crafted":583397}
官方进度 50/51（非可选）  主线 33/34  全节点 52/64  moonLanded=false  下一目标 moon 月球着陆
{"phase":"idle","fuel":1000,"rocketInstalled":true,"padInstalled":true,"countdown":0,"ticks":0,"height":64,"fraction":0,"moonLanded":false,"wither":null}
库存 平台 0/9 火箭 0/1 燃料 9000 mB
c1835 glassTank 储罐 #propellant 空转 {"x":8480,"y":160,"w":240,"h":460,"fitted":true}
moon 月球着陆  启动倒计时并完成登月，着陆后达成最终任务。
· rocket 1阶火箭（货舱 0 格）
~~~

### [11-countdown](11-countdown.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 2024812.0 秒 clear  {"clicks":25636,"gathered":136613,"crafted":583408}
官方进度 50/51（非可选）  主线 33/34  全节点 52/64  moonLanded=false  下一目标 moon 月球着陆
{"phase":"countdown","fuel":1000,"rocketInstalled":true,"padInstalled":true,"countdown":220,"ticks":0,"height":64,"fraction":0.0,"moonLanded":false,"wither":null}
库存 平台 0/9 火箭 0/1 燃料 9000 mB
c1835 glassTank 储罐 #propellant 空转 {"x":8480,"y":160,"w":240,"h":460,"fitted":true}
moon 月球着陆  启动倒计时并完成登月，着陆后达成最终任务。
· rocket 1阶火箭（货舱 0 格）
~~~

### [11-ascent](11-ascent.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 2024883.0 秒 clear  {"clicks":25636,"gathered":136613,"crafted":583495}
官方进度 50/51（非可选）  主线 33/34  全节点 52/64  moonLanded=false  下一目标 moon 月球着陆
{"phase":"ascent","fuel":600,"rocketInstalled":true,"padInstalled":true,"countdown":0,"ticks":1200,"height":1189.5,"fraction":0.0,"moonLanded":false,"wither":null}
库存 平台 0/9 火箭 0/1 燃料 9000 mB
c1835 glassTank 储罐 #propellant 空转 {"x":8480,"y":160,"w":240,"h":460,"fitted":true}
moon 月球着陆  启动倒计时并完成登月，着陆后达成最终任务。
· rocket 1阶火箭（货舱 0 格）
~~~

### [11-moon](11-moon.txt)

~~~text
GTIdle 0.13.11 demo overworld 游戏 2024884.0 秒 clear  {"clicks":25636,"gathered":136613,"crafted":583497}
官方进度 51/51（非可选）  主线 34/34  全节点 53/64  moonLanded=true
{"phase":"landed","fuel":597,"rocketInstalled":true,"padInstalled":true,"countdown":0,"ticks":1211,"height":1200.5,"fraction":0,"moonLanded":true,"wither":null}
库存 平台 0/9 火箭 0/1 燃料 9000 mB
c1835 glassTank 储罐 #propellant 空转 {"x":8480,"y":160,"w":240,"h":460,"fitted":true}
moon 月球着陆  启动倒计时并完成登月，着陆后达成最终任务。
✓ rocket 1阶火箭（货舱 0 格）
~~~
