-- ============================================================================
-- 我在武侠世界卖兵器 - 空项目骨架
-- 平台: 手机竖屏
-- UI 系统: urhox-libs/UI (Yoga Flexbox + NanoVG)
-- ============================================================================

local UI = require("urhox-libs/UI")

local CONFIG = {
    Title = "我在武侠世界卖兵器",
}

local uiRoot_ = nil
local debugDraw_ = false

-- ============================================================================
-- 生命周期
-- ============================================================================

function Start()
    graphics.windowTitle = CONFIG.Title

    InitUI()
    CreateGameContent()
    CreateUI()
    SubscribeToEvents()

    print("=== Game Started: " .. CONFIG.Title .. " ===")
end

function Stop()
    UI.Shutdown()
end

-- ============================================================================
-- 初始化
-- ============================================================================

function InitUI()
    UI.Init({
        theme = "default-dark",
        scale = UI.Scale.DEFAULT,
    })
end

function CreateGameContent()
    -- 空项目:后续在此填充游戏内容
end

-- ============================================================================
-- UI
-- ============================================================================

function CreateUI()
    local title = UI.Label {
        id = "title",
        text = CONFIG.Title,
        fontSize = 32,
    }
    local hint = UI.Label {
        id = "hint",
        text = "空项目骨架,等待填充内容",
        fontSize = 14,
    }

    uiRoot_ = UI.Panel {
        id = "root",
        width = "100%",
        height = "100%",
        justifyContent = "center",
        alignItems = "center",
        gap = 12,
        children = { title, hint },
    }

    UI.SetRoot(uiRoot_)
end

-- ============================================================================
-- 事件
-- ============================================================================

function SubscribeToEvents()
    SubscribeToEvent("Update", "HandleUpdate")
end

function HandleUpdate(eventType, eventData)
    local timeStep = eventData:GetFloat("TimeStep")
    -- 空项目:后续在此填充每帧逻辑
    if debugDraw_ then
        print("[update] dt=" .. string.format("%.3f", timeStep))
    end
end
