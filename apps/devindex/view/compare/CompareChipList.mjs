import ChipComponent from '../../../../node_modules/neo.mjs/src/component/Chip.mjs';
import ChipList      from '../../../../node_modules/neo.mjs/src/list/Chip.mjs';
import Store         from '../../../../node_modules/neo.mjs/src/data/Store.mjs';

/**
 * @summary Store-backed `Neo.list.Chip` rendering selected comparison developers as removable chips
 * while preserving DOM nodes and keyboard focus on incremental removals.
 *
 * @class DevIndex.view.compare.CompareChipList
 * @extends Neo.list.Chip
 */
class CompareChipList extends ChipList {
    static config = {
        /**
         * @member {String} className='DevIndex.view.compare.CompareChipList'
         * @protected
         */
        className: 'DevIndex.view.compare.CompareChipList',
        /**
         * @member {String[]} cls=['compare-tray-chips']
         * @reactive
         */
        cls: ['compare-tray-chips'],
        /**
         * Chips act as removal affordances rather than a list selection model.
         * @member {Boolean} disableSelection=true
         * @reactive
         */
        disableSelection: true,
        /**
         * @member {String} displayField='label'
         */
        displayField: 'label',
        /**
         * @member {Object} itemDefaults
         */
        itemDefaults: {
            module         : ChipComponent,
            iconCls        : 'fa-solid fa-circle',
            useDomListeners: false
        },
        /**
         * Flow chips horizontally and wrap cleanly inside the tray.
         * @member {Boolean} stacked=false
         * @reactive
         */
        stacked: false,
        /**
         * Small local store holding `{cls, label, login}` records for the selected developers.
         * @member {Object} store
         * @reactive
         */
        store: {
            module     : Store,
            keyProperty: 'login',
            model      : {
                fields: [{
                    name: 'cls',
                    type: 'Array'
                }, {
                    name: 'label',
                    type: 'String'
                }, {
                    name: 'login',
                    type: 'String'
                }]
            }
        }
    }

    /**
     * Input modality captured from the most recent close-button activation (`'keyboard'` or `'pointer'`).
     * @member {String} lastCloseModality='pointer'
     * @protected
     */
    lastCloseModality = 'pointer'

    /**
     * @summary Registers one list-level delegated listener for chip close buttons because component-list
     * items render via VDOM references rather than mounted child containers.
     * @param {Object} config Instance configuration.
     */
    construct(config) {
        super.construct(config);

        let me = this;

        me.addDomListeners({
            click   : me.onChipCloseClick,
            delegate: 'neo-chip-close-button',
            scope   : me
        })
    }

    /**
     * @summary Reuses chip instances per slot and syncs their login value, close-button id, and accessible label.
     * @param {Object} record Store record for the chip.
     * @param {Number} index  Zero-based slot index.
     * @returns {Object[]}
     */
    createItemContent(record, index) {
        let me      = this,
            oldItem = me.items?.[index],
            result  = super.createItemContent(record, index),
            item    = me.items[index];

        if (!oldItem) {
            item.on('remove', me.onChipRemove, me)
        }

        item.vdom.cn[2].id = `${item.id}__close`;

        item.setSilent({
            closable   : true,
            removeLabel: `Remove ${record.label} from comparison`,
            value      : record.login
        });

        if (oldItem) {
            me.updateDepth = 2
        }

        return result
    }

    /**
     * @summary Moves DOM focus onto the close button of the chip at `index`.
     * @param {Number} index                 Zero-based chip slot index.
     * @param {String} [modality='keyboard'] Focus modality forwarded to `DomAccess#focus`.
     */
    focusCloseButton(index, modality='keyboard') {
        let chip       = this.items?.[index],
            closeBtnId = chip?.vdom?.cn?.[2]?.id;

        if (closeBtnId) {
            chip.focus({id: closeBtnId, modality})
        }
    }

    /**
     * @summary Routes delegated close-button activation (pointer or Enter/Space) to the owning `Chip` component.
     * @param {Object} data Delegated DOM click event payload.
     * @protected
     */
    onChipCloseClick(data) {
        let me       = this,
            chipNode = data?.path?.find(node => (Array.isArray(node.cls) ? node.cls : node.cls?.split(/\s+/))?.includes('neo-chip')),
            chip     = chipNode && Neo.getComponent(chipNode.id);

        me.lastCloseModality = data?.detail === 0 ? 'keyboard' : 'pointer';

        chip?.onCloseButtonClick(data)
    }

    /**
     * @summary Emits `chipRemove` with the removed chip's slot index, login value, and activation modality.
     * @param {Object}             data           Chip `remove` event payload.
     * @param {Neo.component.Chip} data.component Chip that initiated removal.
     * @param {String}             data.value     GitHub login to remove.
     * @protected
     */
    onChipRemove({component, value}) {
        let me    = this,
            index = me.items ? me.items.indexOf(component) : -1;

        me.fire('chipRemove', {
            component,
            index,
            login   : value,
            modality: me.lastCloseModality
        })
    }

    /**
     * @summary Retires spare pooled chip components once the DOM-confirmed VNode no longer references them.
     * @param {Object}           data           VDOM update response payload.
     * @param {Set<String>|null} mergedChildIds Merged child component ids for this flight.
     * @protected
     */
    resolveVdomUpdate(data, mergedChildIds) {
        this.trimRenderedItems();
        super.resolveVdomUpdate(data, mergedChildIds)
    }

    /**
     * @summary Destroys trailing chip instances absent from both the live VNode and desired VDOM.
     * @protected
     */
    trimRenderedItems() {
        let me = this;

        if (me.isDestroyed) {
            return
        }

        let renderedCount = Math.max(me.vnode?.childNodes?.length || 0, me.vdom.cn.length);

        while (me.items?.length > renderedCount) {
            me.items.pop().destroy()
        }
    }
}

export default Neo.setupClass(CompareChipList);
