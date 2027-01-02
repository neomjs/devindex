import Component from '../../../../../node_modules/neo.mjs/src/component/Base.mjs';

/**
 * @summary Displays contributor velocity, acceleration, and consistency heuristic badges.
 *
 * @class DevIndex.view.home.component.Heuristics
 * @extends Neo.component.Base
 */
class Heuristics extends Component {
    static config = {
        /**
         * @member {String} className='DevIndex.view.home.component.Heuristics'
         * @protected
         */
        className: 'DevIndex.view.home.component.Heuristics',
        /**
         * @member {String[]} cls=['devindex-heuristics']
         */
        cls: ['devindex-heuristics'],
        /**
         * @member {Object|null} heuristics_=null
         * @reactive
         */
        heuristics_: null,
        /**
         * @member {Object} _vdom
         */
        _vdom:
        {cn: [
            {tag: 'span', cls: ['devindex-badge']}, // Velocity
            {tag: 'span', cls: ['devindex-badge']}, // Acceleration
            {tag: 'span', cls: ['devindex-badge']}  // Consistency
        ]}
    }

    /**
     * @summary Maps a contributor heuristics payload (`{v, a, c}`) onto canonical badge descriptors.
     * @param {Object|null} heuristics Contributor heuristics object (`{v, a, c}`).
     * @returns {Object[]}
     */
    static getBadges(heuristics) {
        if (!heuristics) {
            return []
        }

        let {a, c, v} = heuristics,
            badges    = [];

        // 1. Velocity (v)
        if (v > 1000) {
            badges.push({cls: 'fire', icon: '🔥', label: 'Superhuman Velocity', title: 'Velocity: Superhuman (>1k/day)'})
        } else if (v > 100) {
            badges.push({cls: 'bolt', icon: '⚡', label: 'High Velocity', title: 'Velocity: High (>100/day)'})
        }

        // 2. Acceleration (a)
        if (a > 10) {
            badges.push({cls: 'rocket', icon: '🚀', label: 'Explosive Growth', title: 'Acceleration: Explosive Growth (>10x)'})
        } else if (a > 2) {
            badges.push({cls: 'trend-up', icon: '📈', label: 'Rising Star', title: 'Acceleration: Rising Star (>2x)'})
        }

        // 3. Consistency (c)
        if (c > 10) {
            badges.push({cls: 'pillar', icon: '🏛️', label: 'Community Pillar', title: 'Consistency: Community Pillar (>10y)'})
        } else if (c > 5) {
            badges.push({cls: 'shield', icon: '🛡️', label: 'Veteran', title: 'Consistency: Veteran (>5y)'})
        }

        // Zero State
        if (badges.length === 0 && c <= 1) {
            badges.push({cls: 'seedling', icon: '🌱', label: 'New Contributor', title: 'New Contributor'})
        }

        return badges
    }

    /**
     * @summary Updates the fixed badge nodes whenever `heuristics` changes.
     * @param {Object|null} value    Updated heuristics payload.
     * @param {Object|null} oldValue Previous heuristics payload.
     * @protected
     */
    afterSetHeuristics(value, oldValue) {
        let me     = this,
            {vdom} = me,
            nodes  = vdom.cn,
            badges = Heuristics.getBadges(value);

        nodes.forEach((node, index) => {
            let badge = badges[index];

            if (badge) {
                node.cls   = ['devindex-badge', badge.cls];
                node.title = badge.title;
                node.text  = badge.icon;
                node.style = null        // Remove visibility: hidden
            } else {
                node.style = {visibility: 'hidden'}
            }
        });

        me.update()
    }
}

export default Neo.setupClass(Heuristics);
