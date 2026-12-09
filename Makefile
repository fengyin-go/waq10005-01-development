.PHONY: install frontend build release recover release-list report diagnose rollback

install:
	cd frontend && npm ci

frontend:
	cd frontend && npm run dev

build:
	cd frontend && npm run build

# 值班发布：产出公开发布包（0 sourcemap）与内部诊断包（含 sourcemap）两个独立交付包。
release:
	cd frontend && npm run release -- $(VERSION)

# 发布中断后按版本恢复，已入册的浏览器报错不丢。
recover:
	cd frontend && npm run release:recover -- $(VERSION)

release-list:
	cd frontend && npm run release:list

# 接收浏览器报错 JSON：make report FILE=报告.json
report:
	cd frontend && npm run release:report -- $(FILE)

# 按报告自带版本用同次发布的内部诊断包定位；有待诊断项时退出码 2。
diagnose:
	cd frontend && npm run release:diagnose

# 回退到上一次完整公开发布包：make rollback VERSION=版本号
rollback:
	cd frontend && npm run release:rollback -- $(VERSION)
