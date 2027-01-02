import CompareService from './CompareService.mjs';
import Controller     from '../../../../node_modules/neo.mjs/src/controller/Component.mjs';

/**
 * @summary Handles metric switching, quick-add login submission, incremental card removal with
 * keyboard focus handoff, and clear actions inside {@link DevIndex.view.compare.CompareContainer}.
 *
 * @class DevIndex.view.compare.CompareController
 * @extends Neo.controller.Component
 */
class CompareController extends Controller {
    static config = {
        /**
         * @member {String} className='DevIndex.view.compare.CompareController'
         * @protected
         */
        className: 'DevIndex.view.compare.CompareController'
    }

    /**
     * @summary Adds the typed login from the quick-add field to the active comparison.
     */
    onAddLoginClick() {
        let me    = this,
            field = me.getReference('compare-add-field'),
            login = CompareService.normalizeLogin(field?.value);

        if (!login) {
            return
        }

        me.component.droppedLogins = [];

        let result = CompareService.mutateLogins(me.component, 'add', login);

        if (result?.added && field) {
            field.value = ''
        }
    }

    /**
     * @summary Submits the quick-add login input on Enter.
     * @param {Object} data Keyboard event payload from the quick-add field.
     */
    onAddLoginKeyDown(data) {
        if (data?.key === 'Enter') {
            this.onAddLoginClick()
        }
    }

    /**
     * @summary Clears all compared developers, dismisses any unknown-login notice, and moves keyboard focus to the quick-add input.
     * @param {Object} [data] Button click event payload.
     */
    onClearCompareClick(data) {
        let me = this;

        me.component.droppedLogins = [];

        if (data?.detail === 0) {
            me.component.pendingFocusAfterRemove = {index: 0, modality: 'keyboard'}
        }

        CompareService.mutateLogins(me.component, 'clear')
    }

    /**
     * @summary Switches the active aligned-timeline metric (`total`, `public`, `commits`, `private`).
     * @param {Object} data Button click payload carrying the target `metricMode`.
     */
    onMetricButtonClick(data) {
        let metric = data?.component?.metricMode;

        if (metric) {
            this.component.metricMode = metric
        }
    }

    /**
     * @summary Removes one developer card while capturing its slot index and input modality so focus
     * hands off cleanly to the adjacent card's remove button or the quick-add field.
     * @param {Object} data Button click event payload carrying `component.compareLogin`.
     */
    onRemoveCompareCard(data) {
        let me    = this,
            login = data?.component?.compareLogin;

        if (!login) {
            return
        }

        let cards        = me.getReference('compare-cards-grid')?.items || [],
            lower        = login.toLowerCase(),
            removedIndex = cards.findIndex(card => card.compareLogin?.toLowerCase() === lower);

        me.component.pendingFocusAfterRemove = {
            index   : removedIndex >= 0 ? removedIndex : 0,
            modality: data?.detail === 0 ? 'keyboard' : 'pointer'
        };

        CompareService.mutateLogins(me.component, 'remove', login)
    }
}

export default Neo.setupClass(CompareController);
