import Controller from '../../../../node_modules/neo.mjs/src/controller/Component.mjs';

/**
 * @summary Handles metric switching, quick-add login submission, chip removal, and navigation actions
 * inside {@link DevIndex.view.compare.CompareContainer}.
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
            login = String(field?.value || '').trim().replace(/^@+/, '');

        if (!login) {
            return
        }

        let viewportController = me.component.up('viewport')?.getController();

        if (viewportController?.addCompareLogin) {
            let result = viewportController.addCompareLogin(login);

            if (result.added && field) {
                field.value = ''
            }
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
     * @summary Switches the active aligned-timeline metric (`total`, `public`, `commits`, `private`).
     * @param {Object} data Button click payload carrying the target `metricMode`.
     */
    onMetricButtonClick(data) {
        let metric = data?.component?.metricMode;

        if (metric) {
            this.component.metricMode = metric
        }
    }
}

export default Neo.setupClass(CompareController);
