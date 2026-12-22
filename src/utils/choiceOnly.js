// Element Plus 会在展开、选中和清空时聚焦内部输入框
// 纯选择框用按钮接收焦点，保留方向键操作，避免触屏唤起系统键盘
export function choiceOnly(el) {
    const input = el.querySelector('input.el-select__input[role="combobox"]');
    if (!input) return;

    if (input.readOnly) {
        if (input.type !== 'button') {
            input.type = 'button';
            input.setAttribute('inputmode', 'none');
        }
    } else if (input.type === 'button') {
        input.type = 'text';
        input.removeAttribute('inputmode');
    }
}
